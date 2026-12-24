#!/usr/bin/env python3
"""Read-only passive TCP observer for game-test UI click verification.

Passively reads local tcpdump output (offline .pcap or live -i pktap when
/dev/bpf0 is readable) for the game's long-connection TCP port (default 17001).
Never modifies, injects, or replays any network traffic.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import struct
import subprocess
import sys
import threading
import time
from collections import deque
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any, BinaryIO, Deque, Dict, Iterable, List, Optional, Set, Tuple

DEFAULT_GAME_PORT = 17001
HEARTBEAT_MSG_IDS: Set[int] = {0x0068}
TCPDUMP_BIN = "/usr/sbin/tcpdump"

_PKT_HEADER_RE = re.compile(
    r"^(?P<ts>\d{2}:\d{2}:\d{2}\.\d+)\s+IP\s+"
    r"(?P<src_ip>\d+\.\d+\.\d+\.\d+)\.(?P<src_port>\d+)\s+>\s+"
    r"(?P<dst_ip>\d+\.\d+\.\d+\.\d+)\.(?P<dst_port>\d+):\s+"
    r"Flags\s+\[(?P<flags>[^\]]+)\].*?length\s+(?P<length>\d+)"
)
_HEX_LINE_RE = re.compile(r"^\s+0x[0-9a-fA-F]+:\s+([0-9a-fA-F\s]+)$")


@dataclass
class GameFrame:
    ts: float
    ts_str: str
    direction: str  # "C2S" or "S2C"
    msg_id: int
    seq: int
    body_len: int
    field1: Optional[int] = None
    varints: Dict[int, List[int]] = field(default_factory=dict)
    strings: List[str] = field(default_factory=list)
    truncated: bool = False

    def to_dict(self) -> Dict[str, Any]:
        d = asdict(self)
        d["msg_id_hex"] = f"0x{self.msg_id:04x}"
        return d


@dataclass
class PairedExchange:
    msg_id: int
    seq: int
    req_ts: float
    resp_ts: Optional[float]
    latency_ms: Optional[float]
    req_body_len: int
    resp_body_len: Optional[int]
    field1: Optional[int]
    resp_strings: List[str] = field(default_factory=list)
    push_msg_ids: List[str] = field(default_factory=list)

    def to_dict(self) -> Dict[str, Any]:
        return {
            "msg_id": self.msg_id,
            "msg_id_hex": f"0x{self.msg_id:04x}",
            "seq": self.seq,
            "req_ts": round(self.req_ts, 6),
            "resp_ts": round(self.resp_ts, 6) if self.resp_ts is not None else None,
            "latency_ms": round(self.latency_ms, 2) if self.latency_ms is not None else None,
            "req_body_len": self.req_body_len,
            "resp_body_len": self.resp_body_len,
            "field1": self.field1,
            "resp_strings": self.resp_strings,
            "push_msg_ids": self.push_msg_ids,
        }


def is_bpf_readable() -> bool:
    """Return True if current user has read permission on /dev/bpf0."""
    return os.access("/dev/bpf0", os.R_OK)


def _detect_default_interface() -> str:
    """Detect the active default route interface (e.g. utun4 or en0)."""
    try:
        proc = subprocess.run(
            ["/sbin/route", "-n", "get", "default"],
            capture_output=True,
            text=True,
            timeout=2.0,
            check=False,
        )
        if proc.returncode == 0:
            m = re.search(r"^\s*interface:\s*(\S+)", proc.stdout, re.MULTILINE)
            if m:
                return m.group(1)
    except Exception:
        pass
    return "en0"


def _ts_str_to_seconds(ts_str: str) -> float:
    parts = ts_str.split(":")
    if len(parts) != 3:
        return 0.0
    return int(parts[0]) * 3600 + int(parts[1]) * 60 + float(parts[2])


def extract_tcp_payload(ip_bytes: bytes) -> bytes:
    """Extract TCP payload bytes from raw IPv4 packet bytes."""
    if len(ip_bytes) < 20:
        return b""
    version = ip_bytes[0] >> 4
    if version != 4:
        return b""
    ihl = (ip_bytes[0] & 0x0F) * 4
    if len(ip_bytes) < ihl + 20:
        return b""
    proto = ip_bytes[9]
    if proto != 6:  # TCP
        return b""
    tcp_hdr_len = ((ip_bytes[ihl + 12] >> 4) & 0x0F) * 4
    offset = ihl + tcp_hdr_len
    if offset > len(ip_bytes):
        return b""
    return ip_bytes[offset:]


def _read_varint(buf: bytes, pos: int) -> Tuple[Optional[int], int]:
    result = 0
    shift = 0
    while pos < len(buf) and shift < 64:
        b = buf[pos]
        pos += 1
        result |= (b & 0x7F) << shift
        if not (b & 0x80):
            return result, pos
        shift += 7
    return None, pos


def _extract_utf8_strings(buf: bytes, max_strings: int = 8) -> List[str]:
    """Best-effort extraction of readable UTF-8 strings inside protobuf wire data."""
    found: List[str] = []
    seen: Set[str] = set()

    def _walk(data: bytes, depth: int) -> None:
        if depth > 4 or len(found) >= max_strings:
            return
        pos = 0
        n = len(data)
        while pos < n and len(found) < max_strings:
            tag, next_pos = _read_varint(data, pos)
            if tag is None or tag == 0:
                break
            wire_type = tag & 0x07
            pos = next_pos
            if wire_type == 0:  # varint
                val, pos = _read_varint(data, pos)
                if val is None:
                    break
            elif wire_type == 1:  # 64-bit
                pos += 8
            elif wire_type == 5:  # 32-bit
                pos += 4
            elif wire_type == 2:  # length-delimited
                length, pos = _read_varint(data, pos)
                if length is None or length < 0 or pos + length > n:
                    break
                chunk = data[pos : pos + length]
                pos += length
                if 2 <= length <= 64:
                    try:
                        text = chunk.decode("utf-8")
                        if text.isprintable() and any(
                            ("\u4e00" <= ch <= "\u9fff")
                            or ("\u3040" <= ch <= "\u30ff")
                            or ch.isalpha()
                            for ch in text
                        ):
                            cleaned = text.strip()
                            if cleaned and cleaned not in seen:
                                seen.add(cleaned)
                                found.append(cleaned)
                                continue
                    except UnicodeDecodeError:
                        pass
                if length >= 4:
                    _walk(chunk, depth + 1)
            else:
                break

    _walk(buf, 0)
    return found


def decode_protobuf_top_level(body: bytes) -> Tuple[Optional[int], Dict[int, List[int]], List[str]]:
    """Decode top-level varints and readable UTF-8 strings from raw protobuf bytes."""
    varints: Dict[int, List[int]] = {}
    pos = 0
    n = len(body)
    while pos < n:
        tag, next_pos = _read_varint(body, pos)
        if tag is None or tag == 0:
            break
        field_num = tag >> 3
        wire_type = tag & 0x07
        pos = next_pos
        if wire_type == 0:
            val, pos = _read_varint(body, pos)
            if val is None:
                break
            varints.setdefault(field_num, []).append(val)
        elif wire_type == 1:
            if pos + 8 > n:
                break
            pos += 8
        elif wire_type == 5:
            if pos + 4 > n:
                break
            pos += 4
        elif wire_type == 2:
            length, pos = _read_varint(body, pos)
            if length is None or length < 0 or pos + length > n:
                break
            pos += length
        else:
            break
    field1 = varints[1][0] if 1 in varints and varints[1] else None
    strings = _extract_utf8_strings(body)
    return field1, varints, strings


def decode_frames_from_payload(
    direction: str,
    payload: bytes,
    ts: float,
    ts_str: str,
    declared_len: int,
) -> List[GameFrame]:
    """Decode one or more game protocol frames from a single TCP payload chunk.

    C2S framing: uint16_be(length) + uint16_be(msg_id) + uint32_be(seq) + body
    S2C framing: uint32_be(length) + uint16_be(msg_id) + uint32_be(seq) + body
    """
    frames: List[GameFrame] = []
    pos = 0
    n = len(payload)
    truncated_pkt = declared_len > n

    if direction == "C2S":
        while pos + 8 <= n:
            frame_len = struct.unpack(">H", payload[pos : pos + 2])[0]
            if frame_len < 6 or frame_len > 65535:
                break
            msg_id, seq = struct.unpack(">HI", payload[pos + 2 : pos + 8])
            body_end = pos + 2 + frame_len
            is_trunc = body_end > n
            body = payload[pos + 8 : min(body_end, n)]
            frames.append(
                GameFrame(
                    ts=ts,
                    ts_str=ts_str,
                    direction="C2S",
                    msg_id=msg_id,
                    seq=seq,
                    body_len=max(0, frame_len - 6),
                    truncated=is_trunc or truncated_pkt,
                )
            )
            if is_trunc:
                break
            pos = body_end
    else:
        while pos + 10 <= n:
            frame_len = struct.unpack(">I", payload[pos : pos + 4])[0]
            if frame_len < 6 or frame_len > 2_000_000:
                break
            msg_id, seq = struct.unpack(">HI", payload[pos + 4 : pos + 10])
            body_end = pos + 4 + frame_len
            is_trunc = body_end > n
            body = payload[pos + 10 : min(body_end, n)]
            field1, varints, strings = decode_protobuf_top_level(body)
            frames.append(
                GameFrame(
                    ts=ts,
                    ts_str=ts_str,
                    direction="S2C",
                    msg_id=msg_id,
                    seq=seq,
                    body_len=max(0, frame_len - 6),
                    field1=field1,
                    varints=varints,
                    strings=strings,
                    truncated=is_trunc or truncated_pkt,
                )
            )
            if is_trunc:
                break
            pos = body_end

    return frames


def _read_exact(stream: BinaryIO, n: int) -> bytes:
    """Read exactly n bytes from a binary stream unless EOF occurs early."""
    chunks: List[bytes] = []
    remaining = n
    while remaining > 0:
        chunk = stream.read(remaining)
        if not chunk:
            break
        chunks.append(chunk)
        remaining -= len(chunk)
    return b"".join(chunks)


def _extract_ipv4_slice(linktype: int, pkt_data: bytes) -> bytes:
    """Strip link-layer header based on pcap linktype and return IPv4 packet slice."""
    n = len(pkt_data)
    if linktype == 1:  # DLT_EN10MB
        if n < 14:
            return b""
        eth_type = struct.unpack(">H", pkt_data[12:14])[0]
        offset = 14
        while eth_type in (0x8100, 0x88A8) and offset + 4 <= n:
            eth_type = struct.unpack(">H", pkt_data[offset + 2 : offset + 4])[0]
            offset += 4
        if eth_type != 0x0800:
            return b""
        return pkt_data[offset:]
    if linktype == 0:  # DLT_NULL (4B BSD loopback)
        if n < 4:
            return b""
        return pkt_data[4:]
    if linktype == 101:  # DLT_RAW
        return pkt_data
    if linktype in (149, 258):  # DLT_PKTAP / APPLE_PKTAP
        if n < 8:
            return b""
        pth_len = struct.unpack("<I", pkt_data[:4])[0]
        if pth_len < 4 or pth_len >= n:
            return b""
        inner_dlt = struct.unpack("<I", pkt_data[4:8])[0]
        return _extract_ipv4_slice(inner_dlt, pkt_data[pth_len:])
    return b""


def parse_pcap_stream(
    stream: BinaryIO,
    game_port: int = DEFAULT_GAME_PORT,
    use_wall_clock: bool = False,
) -> Iterable[GameFrame]:
    """Stream-parse binary `tcpdump -w -` / pcap stream without hex formatting overhead."""
    ghdr = _read_exact(stream, 24)
    if len(ghdr) < 24:
        return
    magic = ghdr[:4]
    if magic == b"\xd4\xc3\xb2\xa1":
        endian, ns_res = "<", False
    elif magic == b"\xa1\xb2\xc3\xd4":
        endian, ns_res = ">", False
    elif magic == b"\x4d\x3c\xb2\xa1":
        endian, ns_res = "<", True
    elif magic == b"\xa1\xb2\x3c\x4d":
        endian, ns_res = ">", True
    else:
        return

    linktype = struct.unpack(f"{endian}I", ghdr[20:24])[0]
    pkt_hdr_fmt = f"{endian}IIII"

    while True:
        phdr = _read_exact(stream, 16)
        if len(phdr) < 16:
            break
        ts_sec, ts_sub, incl_len, _orig_len = struct.unpack(pkt_hdr_fmt, phdr)
        if incl_len > 10_000_000:
            break
        pkt_data = _read_exact(stream, incl_len)
        if len(pkt_data) < incl_len:
            break

        ip_bytes = _extract_ipv4_slice(linktype, pkt_data)
        if len(ip_bytes) < 20 or (ip_bytes[0] >> 4) != 4:
            continue
        ihl = (ip_bytes[0] & 0x0F) * 4
        if len(ip_bytes) < ihl + 20 or ip_bytes[9] != 6:
            continue

        src_port, dst_port = struct.unpack(">HH", ip_bytes[ihl : ihl + 4])
        if dst_port == game_port:
            direction = "C2S"
        elif src_port == game_port:
            direction = "S2C"
        else:
            continue

        payload = extract_tcp_payload(ip_bytes)
        if not payload:
            continue

        total_len = struct.unpack(">H", ip_bytes[2:4])[0]
        tcp_hdr_len = ((ip_bytes[ihl + 12] >> 4) & 0x0F) * 4
        declared_payload_len = max(len(payload), total_len - ihl - tcp_hdr_len)

        sub_denom = 1_000_000_000.0 if ns_res else 1_000_000.0
        pkt_ts = ts_sec + (ts_sub / sub_denom)
        ts = time.time() if use_wall_clock else pkt_ts
        tm = time.localtime(int(pkt_ts))
        usec = int((ts_sub / (1000.0 if ns_res else 1.0)) % 1_000_000)
        ts_str = f"{tm.tm_hour:02d}:{tm.tm_min:02d}:{tm.tm_sec:02d}.{usec:06d}"

        for frame in decode_frames_from_payload(
            direction=direction,
            payload=payload,
            ts=ts,
            ts_str=ts_str,
            declared_len=declared_payload_len,
        ):
            yield frame


def parse_tcpdump_lines(
    lines: Iterable[str],
    game_port: int = DEFAULT_GAME_PORT,
    use_wall_clock: bool = False,
) -> Iterable[GameFrame]:
    """Stream-parse `tcpdump -nn -x` lines and yield decoded GameFrame objects."""
    cur_meta: Optional[Dict[str, Any]] = None
    cur_hex: List[str] = []

    def _flush() -> List[GameFrame]:
        if cur_meta is None or not cur_hex:
            return []
        raw_hex = "".join(cur_hex)
        try:
            ip_bytes = bytes.fromhex(raw_hex)
        except ValueError:
            return []
        payload = extract_tcp_payload(ip_bytes)
        if not payload:
            return []
        ts = time.time() if use_wall_clock else _ts_str_to_seconds(cur_meta["ts_str"])
        return decode_frames_from_payload(
            direction=cur_meta["direction"],
            payload=payload,
            ts=ts,
            ts_str=cur_meta["ts_str"],
            declared_len=cur_meta["length"],
        )

    for line in lines:
        m = _PKT_HEADER_RE.match(line)
        if m:
            for frame in _flush():
                yield frame
            cur_hex = []
            src_port = int(m.group("src_port"))
            dst_port = int(m.group("dst_port"))
            declared_len = int(m.group("length"))
            if declared_len == 0:
                cur_meta = None
                continue
            if dst_port == game_port:
                direction = "C2S"
            elif src_port == game_port:
                direction = "S2C"
            else:
                cur_meta = None
                continue
            cur_meta = {
                "ts_str": m.group("ts"),
                "direction": direction,
                "length": declared_len,
            }
            continue

        if cur_meta is not None:
            hm = _HEX_LINE_RE.match(line)
            if hm:
                cur_hex.append(hm.group(1).replace(" ", "").strip())

    for frame in _flush():
        yield frame


def pair_frames(
    frames: Iterable[GameFrame],
    ignore_msg_ids: Optional[Set[int]] = None,
    push_window_sec: float = 0.5,
) -> Tuple[List[PairedExchange], List[GameFrame]]:
    """Pair C2S requests with S2C responses by (msg_id, seq) and collect server pushes."""
    ignored = ignore_msg_ids or set()
    pending: Dict[Tuple[int, int], PairedExchange] = {}
    exchanges: List[PairedExchange] = []
    pushes: List[GameFrame] = []

    for f in frames:
        if f.msg_id in ignored:
            continue
        if f.direction == "C2S":
            ex = PairedExchange(
                msg_id=f.msg_id,
                seq=f.seq,
                req_ts=f.ts,
                resp_ts=None,
                latency_ms=None,
                req_body_len=f.body_len,
                resp_body_len=None,
                field1=None,
            )
            pending[(f.msg_id, f.seq)] = ex
            exchanges.append(ex)
        else:
            if f.seq == 0:
                pushes.append(f)
                # Attach push to recent responses within push_window_sec
                for ex in reversed(exchanges):
                    if ex.resp_ts is not None and 0.0 <= (f.ts - ex.resp_ts) <= push_window_sec:
                        tag = f"0x{f.msg_id:04x}"
                        if tag not in ex.push_msg_ids:
                            ex.push_msg_ids.append(tag)
                        break
            else:
                key = (f.msg_id, f.seq)
                ex = pending.pop(key, None)
                if ex is not None:
                    ex.resp_ts = f.ts
                    ex.latency_ms = max(0.0, (f.ts - ex.req_ts) * 1000.0)
                    ex.resp_body_len = f.body_len
                    ex.field1 = f.field1
                    ex.resp_strings = f.strings

    return exchanges, pushes


class NetObserver:
    """Read-only background TCP observer for live click-ack verification.

    Gracefully becomes a no-op (available=False) if /dev/bpf0 is not readable.
    """

    def __init__(
        self,
        game_port: int = DEFAULT_GAME_PORT,
        game_host: Optional[str] = None,
        interface: str = "auto",
        max_history: int = 500,
    ) -> None:
        self.game_port = game_port
        self.game_host = game_host
        self.interface = _detect_default_interface() if interface == "auto" else interface
        self._proc: Optional[subprocess.Popen[bytes]] = None
        self._thread: Optional[threading.Thread] = None
        self._cond = threading.Condition()
        self._frames: Deque[GameFrame] = deque(maxlen=max_history)
        self._running = False
        self.available = False
        self.error: Optional[str] = None

    def start(self) -> bool:
        if not is_bpf_readable():
            self.available = False
            self.error = "no_bpf_permission"
            return False
        bpf_filter = f"tcp port {self.game_port}"
        if self.game_host:
            bpf_filter = f"host {self.game_host} and {bpf_filter}"
        cmd = [
            TCPDUMP_BIN,
            "-i",
            self.interface,
            "-nn",
            "-U",
            "-s",
            "0",
            "-w",
            "-",
            bpf_filter,
        ]
        try:
            self._proc = subprocess.Popen(
                cmd,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=False,
                bufsize=0,
            )
        except OSError as exc:
            self.available = False
            self.error = str(exc)
            return False

        time.sleep(0.15)
        if self._proc.poll() is not None:
            err_msg = ""
            try:
                if self._proc.stderr is not None:
                    err_msg = self._proc.stderr.read().decode("utf-8", errors="replace").strip()
            except Exception:
                pass
            for pipe in (self._proc.stdout, self._proc.stderr):
                if pipe is not None:
                    try:
                        pipe.close()
                    except Exception:
                        pass
            self.available = False
            self.error = err_msg or f"tcpdump_exited_{self._proc.returncode}"
            self._proc = None
            return False

        self._running = True
        self.available = True
        self._thread = threading.Thread(target=self._reader_loop, daemon=True)
        self._thread.start()
        return True

    def _reader_loop(self) -> None:
        assert self._proc is not None and self._proc.stdout is not None
        try:
            for frame in parse_pcap_stream(
                self._proc.stdout,
                game_port=self.game_port,
                use_wall_clock=True,
            ):
                with self._cond:
                    self._frames.append(frame)
                    self._cond.notify_all()
                if not self._running:
                    break
        except Exception:
            pass

    def stop(self) -> None:
        with self._cond:
            self._running = False
            self._cond.notify_all()
        if self._proc is not None:
            try:
                self._proc.terminate()
                self._proc.wait(timeout=2.0)
            except Exception:
                try:
                    self._proc.kill()
                except Exception:
                    pass
            self._proc = None

    def __enter__(self) -> "NetObserver":
        self.start()
        return self

    def __exit__(self, *args: Any) -> None:
        self.stop()

    def get_frames_since(self, since_ts: float) -> List[GameFrame]:
        with self._cond:
            return [f for f in self._frames if f.ts >= since_ts]

    def wait_for_click_ack(
        self,
        since_ts: float,
        timeout: float = 1.5,
        ignore_msg_ids: Optional[Set[int]] = None,
        poll_interval: float = 0.05,
    ) -> Dict[str, Any]:
        """Wait for a non-heartbeat C2S request + matching S2C response after since_ts."""
        if not self.available:
            return {
                "available": False,
                "triggered": False,
                "acked": False,
                "exchanges": [],
                "pushes": [],
                "error": self.error,
            }

        ignored = HEARTBEAT_MSG_IDS if ignore_msg_ids is None else ignore_msg_ids
        deadline = time.monotonic() + timeout
        last_exchanges: List[PairedExchange] = []
        last_pushes: List[GameFrame] = []

        while True:
            with self._cond:
                frames = [f for f in self._frames if f.ts >= since_ts]
                exchanges, pushes = pair_frames(frames, ignore_msg_ids=ignored)
                last_exchanges = exchanges
                last_pushes = pushes
                if exchanges and all(ex.resp_ts is not None for ex in exchanges):
                    # Brief grace window (80ms) to catch immediate follow-up server pushes
                    grace_deadline = time.monotonic() + 0.08
                    while True:
                        rem_grace = grace_deadline - time.monotonic()
                        if rem_grace <= 0:
                            break
                        self._cond.wait(timeout=rem_grace)
                    frames = [f for f in self._frames if f.ts >= since_ts]
                    last_exchanges, last_pushes = pair_frames(frames, ignore_msg_ids=ignored)
                    break

                remaining = deadline - time.monotonic()
                if remaining <= 0 or not self._running:
                    break
                wait_slice = remaining if poll_interval <= 0 else remaining
                self._cond.wait(timeout=wait_slice)

        triggered = len(last_exchanges) > 0
        acked = triggered and any(ex.resp_ts is not None for ex in last_exchanges)
        return {
            "available": True,
            "triggered": triggered,
            "acked": acked,
            "exchanges": [ex.to_dict() for ex in last_exchanges],
            "pushes": [f.to_dict() for f in last_pushes],
        }


def parse_pcap_file(
    pcap_path: str,
    game_port: int = DEFAULT_GAME_PORT,
    include_heartbeat: bool = False,
) -> Dict[str, Any]:
    """Run offline `tcpdump -nn -x -r` on a .pcap file and return structured results."""
    proc = subprocess.run(
        [TCPDUMP_BIN, "-nn", "-x", "-r", pcap_path],
        capture_output=True,
        text=True,
        check=False,
    )
    if proc.returncode != 0:
        raise RuntimeError(f"tcpdump failed ({proc.returncode}): {proc.stderr.strip()}")
    frames = list(parse_tcpdump_lines(proc.stdout.splitlines(), game_port=game_port))
    ignored = set() if include_heartbeat else HEARTBEAT_MSG_IDS
    exchanges, pushes = pair_frames(frames, ignore_msg_ids=ignored)
    return {
        "pcap": pcap_path,
        "game_port": game_port,
        "total_frames": len(frames),
        "exchanges": [ex.to_dict() for ex in exchanges],
        "pushes": [f.to_dict() for f in pushes],
    }


DEFAULT_PROTOCOL_MAP_PATH = Path(__file__).resolve().parents[1] / "artifacts" / "protocol-map.json"
_MAP_LOCK = threading.Lock()
_PROTOCOL_MAP_CACHE: Dict[Path, Tuple[int, Dict[str, Any]]] = {}


def classify_net_calibration(
    reason: str,
    net_ack: Optional[Dict[str, Any]],
    network_required_reasons: Optional[Set[str]] = None,
) -> Optional[str]:
    """Classify a step's network calibration status from its net_ack payload."""
    if not net_ack or not net_ack.get("available"):
        return None
    if net_ack.get("acked"):
        return "ok"
    if net_ack.get("triggered"):
        return "no_server_ack"
    if network_required_reasons and reason in network_required_reasons:
        return "untriggered_network_action"
    return "client_only"


def record_step_protocol(
    reason: str,
    net_ack: Optional[Dict[str, Any]],
    map_path: Path = DEFAULT_PROTOCOL_MAP_PATH,
    *,
    detail: str = "",
) -> None:
    """Persist observed reason -> msg_id mappings from a live step into protocol-map.json."""
    if not reason or not net_ack or not net_ack.get("triggered"):
        return
    exchanges = net_ack.get("exchanges") or []
    pushes = net_ack.get("pushes") or []
    req_ids = [str(ex.get("msg_id_hex")) for ex in exchanges if ex.get("msg_id_hex")]
    push_ids = [str(p.get("msg_id_hex")) for p in pushes if p.get("msg_id_hex")]
    for ex in exchanges:
        for pid in ex.get("push_msg_ids") or []:
            if pid:
                push_ids.append(str(pid))
    field1_vals = [ex.get("field1") for ex in exchanges if ex.get("field1") is not None]

    with _MAP_LOCK:
        resolved_path = map_path.resolve()
        existing: Dict[str, Any] = {}
        try:
            st = resolved_path.stat()
            cached = _PROTOCOL_MAP_CACHE.get(resolved_path)
            if cached is not None and cached[0] == st.st_mtime_ns:
                existing = dict(cached[1])
            else:
                loaded = json.loads(resolved_path.read_text(encoding="utf-8"))
                if isinstance(loaded, dict):
                    existing = loaded
                    _PROTOCOL_MAP_CACHE[resolved_path] = (st.st_mtime_ns, dict(existing))
        except (OSError, json.JSONDecodeError):
            existing = {}

        prev = existing.get(reason)
        entry: Dict[str, Any] = dict(prev) if isinstance(prev, dict) else {}
        merged_msg_ids = sorted(set(entry.get("msg_ids") or []) | set(req_ids))
        merged_push_ids = sorted(set(entry.get("push_msg_ids") or []) | set(push_ids))
        entry["count"] = int(entry.get("count") or 0) + 1
        entry["acked_count"] = int(entry.get("acked_count") or 0) + (1 if net_ack.get("acked") else 0)
        entry["msg_ids"] = merged_msg_ids
        entry["push_msg_ids"] = merged_push_ids
        if field1_vals:
            entry["last_field1"] = field1_vals[-1]
        if detail and not entry.get("sample_detail"):
            entry["sample_detail"] = detail[:120]
        entry["last_seen_at"] = time.strftime("%Y-%m-%d %H:%M:%S")
        existing[reason] = entry

        resolved_path.parent.mkdir(parents=True, exist_ok=True)
        tmp_path = resolved_path.with_name(f".{resolved_path.name}.{os.getpid()}.tmp")
        try:
            tmp_path.write_text(json.dumps(existing, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
            os.replace(tmp_path, resolved_path)
            try:
                _PROTOCOL_MAP_CACHE[resolved_path] = (resolved_path.stat().st_mtime_ns, dict(existing))
            except OSError:
                _PROTOCOL_MAP_CACHE.pop(resolved_path, None)
        finally:
            tmp_path.unlink(missing_ok=True)


def record_action_protocol(
    label: str,
    duration: float,
    map_path: Path,
    game_port: int = DEFAULT_GAME_PORT,
    game_host: Optional[str] = None,
) -> Dict[str, Any]:
    """Record live traffic for `duration` seconds and append observed msg_ids under `label`."""
    if not is_bpf_readable():
        raise PermissionError(
            "/dev/bpf0 is not readable by current user. Install ChmodBPF first."
        )
    start_ts = time.time()
    print(f"[net_observer] Recording '{label}' for {duration:.1f}s on port {game_port}...")
    with NetObserver(game_port=game_port, game_host=game_host) as obs:
        time.sleep(duration)
        frames = obs.get_frames_since(start_ts)
    exchanges, pushes = pair_frames(frames, ignore_msg_ids=HEARTBEAT_MSG_IDS)

    existing: Dict[str, Any] = {}
    if map_path.exists():
        try:
            existing = json.loads(map_path.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            existing = {}

    entry = {
        "recorded_at": time.strftime("%Y-%m-%d %H:%M:%S"),
        "duration_sec": duration,
        "exchanges": [ex.to_dict() for ex in exchanges],
        "push_msg_ids": sorted({f"0x{f.msg_id:04x}" for f in pushes}),
    }
    existing[label] = entry
    map_path.parent.mkdir(parents=True, exist_ok=True)
    map_path.write_text(json.dumps(existing, ensure_ascii=False, indent=2), encoding="utf-8")
    return entry


def main() -> int:
    parser = argparse.ArgumentParser(description="Read-only passive TCP observer for game-test")
    parser.add_argument("--pcap", help="Parse an offline .pcap/.pcapng file")
    parser.add_argument("--record", help="Record a named action into protocol-map.json")
    parser.add_argument("--duration", type=float, default=10.0, help="Recording duration in seconds")
    parser.add_argument("--port", type=int, default=DEFAULT_GAME_PORT, help="Game TCP port")
    parser.add_argument("--host", default=None, help="Optional game server IP filter")
    parser.add_argument("--include-heartbeat", action="store_true", help="Include 0x0068 heartbeats")
    parser.add_argument(
        "--map-file",
        default="artifacts/protocol-map.json",
        help="Output JSON path for --record",
    )
    parser.add_argument("--check-bpf", action="store_true", help="Check if /dev/bpf0 is readable")
    args = parser.parse_args()

    if args.check_bpf:
        ok = is_bpf_readable()
        print(json.dumps({"bpf_readable": ok}))
        return 0 if ok else 1

    if args.pcap:
        res = parse_pcap_file(
            args.pcap,
            game_port=args.port,
            include_heartbeat=args.include_heartbeat,
        )
        print(json.dumps(res, ensure_ascii=False, indent=2))
        return 0

    if args.record:
        res = record_action_protocol(
            label=args.record,
            duration=args.duration,
            map_path=Path(args.map_file),
            game_port=args.port,
            game_host=args.host,
        )
        print(json.dumps(res, ensure_ascii=False, indent=2))
        return 0

    parser.print_help()
    return 0


if __name__ == "__main__":
    sys.exit(main())
