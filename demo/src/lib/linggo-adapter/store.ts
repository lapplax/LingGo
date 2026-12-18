import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import {
  type AgentAttachment,
  type AgentConversationSummary,
  type AgentMessageView,
  type AgentPendingActionView,
  type AgentRunStats,
  type AgentToolEvent,
  type StoredFunctionCall,
  getActiveRun,
  serializeToolEventsAndRunStats,
  toAgentMessageView,
} from '@/lib/linggo-core';

export interface StoredConversation {
  id: number;
  scopeId: number;
  title: string;
  lastPath: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface StoredMessage {
  id: number;
  conversationId: number;
  role: 'user' | 'assistant' | 'tool';
  content: string;
  thinking: string | null;
  callId: string | null;
  functionCallsJson: string | null;
  toolEventsJson: string | null;
  attachmentsJson: string | null;
  runStatsJson: string | null;
  createdAt: Date;
  pendingActions: StoredPendingAction[];
}

export interface StoredPendingAction {
  id: number;
  conversationId: number;
  messageId: number;
  callId: string;
  toolName: string;
  toolTitle: string;
  argsJson: string;
  previewJson: string | null;
  status: AgentPendingActionView['status'];
  resultSummary: string | null;
  errorMessage: string | null;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface DemoNote {
  id: number;
  title: string;
  content: string;
  createdAt: string;
}

export const demoOwner = 'linggo-showcase-demo';

interface SqliteStatement {
  run: (...params: unknown[]) => { changes: number; lastInsertRowid: number | bigint };
  get: (...params: unknown[]) => Record<string, unknown> | undefined;
  all: (...params: unknown[]) => Array<Record<string, unknown>>;
}

interface SqliteDatabase {
  exec: (sql: string) => void;
  prepare: (sql: string) => SqliteStatement;
}

const g = globalThis as unknown as { __linggoDemoSqliteDb?: SqliteDatabase };

function getDb(): SqliteDatabase {
  if (g.__linggoDemoSqliteDb) return g.__linggoDemoSqliteDb;
  const req = createRequire(import.meta.url);
  const { DatabaseSync } = req('node:sqlite') as {
    DatabaseSync: new (filename: string) => SqliteDatabase;
  };
  const dataDir = path.join(process.cwd(), '.data');
  fs.mkdirSync(dataDir, { recursive: true });
  const dbPath = path.join(dataDir, 'linggo-demo.sqlite');
  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS system_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS conversations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      scope_id INTEGER NOT NULL DEFAULT 1,
      title TEXT NOT NULL,
      last_path TEXT NOT NULL DEFAULT '/',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      conversation_id INTEGER NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      thinking TEXT,
      call_id TEXT,
      function_calls_json TEXT,
      tool_events_json TEXT,
      attachments_json TEXT,
      run_stats_json TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS pending_actions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      conversation_id INTEGER NOT NULL,
      message_id INTEGER NOT NULL,
      call_id TEXT NOT NULL,
      tool_name TEXT NOT NULL,
      tool_title TEXT NOT NULL,
      args_json TEXT NOT NULL,
      preview_json TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      result_summary TEXT,
      error_message TEXT,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
      FOREIGN KEY (message_id) REFERENCES messages(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS demo_notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);
  g.__linggoDemoSqliteDb = db;
  return db;
}

function mapConversation(row: Record<string, unknown>): StoredConversation {
  return {
    id: Number(row.id),
    scopeId: Number(row.scope_id),
    title: String(row.title),
    lastPath: String(row.last_path),
    createdAt: new Date(String(row.created_at)),
    updatedAt: new Date(String(row.updated_at)),
  };
}

function mapPendingAction(row: Record<string, unknown>): StoredPendingAction {
  return {
    id: Number(row.id),
    conversationId: Number(row.conversation_id),
    messageId: Number(row.message_id),
    callId: String(row.call_id),
    toolName: String(row.tool_name),
    toolTitle: String(row.tool_title),
    argsJson: String(row.args_json),
    previewJson: row.preview_json === null ? null : String(row.preview_json),
    status: String(row.status) as AgentPendingActionView['status'],
    resultSummary: row.result_summary === null ? null : String(row.result_summary),
    errorMessage: row.error_message === null ? null : String(row.error_message),
    expiresAt: new Date(String(row.expires_at)),
    createdAt: new Date(String(row.created_at)),
    updatedAt: new Date(String(row.updated_at)),
  };
}

export function toPendingView(row: StoredPendingAction): AgentPendingActionView {
  const args: unknown = JSON.parse(row.argsJson);
  if (!args || typeof args !== 'object' || Array.isArray(args)) {
    throw new Error('待确认参数格式错误');
  }
  return {
    id: row.id,
    conversationId: row.conversationId,
    messageId: row.messageId,
    callId: row.callId,
    toolName: row.toolName,
    toolTitle: row.toolTitle,
    args: args as Record<string, unknown>,
    status: row.status,
    resultSummary: row.resultSummary,
    errorMessage: row.errorMessage,
    expiresAt: row.expiresAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export const linggoStore = {
  isAvailable(): boolean {
    try {
      getDb();
      return true;
    } catch {
      return false;
    }
  },

  readKv(key: string): string | null {
    const row = getDb()
      .prepare('SELECT value FROM system_settings WHERE key = ?')
      .get(key);
    return row ? String(row.value) : null;
  },

  writeKv(key: string, value: string): void {
    const now = new Date().toISOString();
    getDb()
      .prepare(
        `INSERT INTO system_settings (key, value, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
      )
      .run(key, value, now);
  },

  listConversations(scopeId = 1): AgentConversationSummary[] {
    const db = getDb();
    const rows = db
      .prepare('SELECT * FROM conversations WHERE scope_id = ? ORDER BY updated_at DESC, id DESC')
      .all(scopeId);
    const pendingStmt = db.prepare(
      "SELECT 1 FROM pending_actions WHERE conversation_id = ? AND status = 'pending' LIMIT 1"
    );
    return rows.map((r) => {
      const c = mapConversation(r);
      const hasPendingAction = Boolean(pendingStmt.get(c.id));
      return {
        id: c.id,
        title: c.title,
        lastPath: c.lastPath,
        createdAt: c.createdAt.toISOString(),
        updatedAt: c.updatedAt.toISOString(),
        isRunning: Boolean(getActiveRun(c.id, demoOwner, c.scopeId)),
        hasPendingAction,
      };
    });
  },

  createConversation(params: {
    scopeId?: number;
    title?: string;
    lastPath?: string;
  }): AgentConversationSummary {
    const now = new Date().toISOString();
    const scopeId = params.scopeId ?? 1;
    const title = params.title?.trim() || '新对话';
    const lastPath = params.lastPath || '/';
    const res = getDb()
      .prepare(
        'INSERT INTO conversations (scope_id, title, last_path, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
      )
      .run(scopeId, title, lastPath, now, now);
    return {
      id: Number(res.lastInsertRowid),
      title,
      lastPath,
      createdAt: now,
      updatedAt: now,
      isRunning: false,
      hasPendingAction: false,
    };
  },

  getConversation(id: number): StoredConversation | null {
    const row = getDb().prepare('SELECT * FROM conversations WHERE id = ?').get(id);
    return row ? mapConversation(row) : null;
  },

  updateConversation(
    id: number,
    patch: Partial<Pick<StoredConversation, 'title' | 'lastPath'>>
  ): void {
    const conv = this.getConversation(id);
    if (!conv) return;
    const title = patch.title !== undefined ? patch.title : conv.title;
    const lastPath = patch.lastPath !== undefined ? patch.lastPath : conv.lastPath;
    getDb()
      .prepare('UPDATE conversations SET title = ?, last_path = ?, updated_at = ? WHERE id = ?')
      .run(title, lastPath, new Date().toISOString(), id);
  },

  deleteConversation(id: number): boolean {
    const res = getDb().prepare('DELETE FROM conversations WHERE id = ?').run(id);
    return res.changes > 0;
  },

  getRawMessages(conversationId: number): StoredMessage[] {
    const db = getDb();
    const msgRows = db
      .prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY id ASC')
      .all(conversationId);
    const paRows = db
      .prepare('SELECT * FROM pending_actions WHERE conversation_id = ? ORDER BY id ASC')
      .all(conversationId);
    const paByMsg = new Map<number, StoredPendingAction[]>();
    for (const r of paRows) {
      const pa = mapPendingAction(r);
      const bucket = paByMsg.get(pa.messageId) ?? [];
      bucket.push(pa);
      paByMsg.set(pa.messageId, bucket);
    }
    return msgRows.map((r) => {
      const id = Number(r.id);
      return {
        id,
        conversationId: Number(r.conversation_id),
        role: String(r.role) as StoredMessage['role'],
        content: String(r.content),
        thinking: r.thinking === null ? null : String(r.thinking),
        callId: r.call_id === null ? null : String(r.call_id),
        functionCallsJson: r.function_calls_json === null ? null : String(r.function_calls_json),
        toolEventsJson: r.tool_events_json === null ? null : String(r.tool_events_json),
        attachmentsJson: r.attachments_json === null ? null : String(r.attachments_json),
        runStatsJson: r.run_stats_json === null ? null : String(r.run_stats_json),
        createdAt: new Date(String(r.created_at)),
        pendingActions: paByMsg.get(id) ?? [],
      };
    });
  },

  getSerializedMessages(conversationId: number): AgentMessageView[] {
    const rows = this.getRawMessages(conversationId);
    const pending = new Map<number, AgentPendingActionView[]>();
    for (const row of rows) {
      if (row.pendingActions.length) pending.set(row.id, row.pendingActions.map(toPendingView));
    }
    return rows.map((row) => toAgentMessageView(row, pending));
  },

  appendMessage(params: {
    conversationId: number;
    role: 'user' | 'assistant' | 'tool';
    content: string;
    thinking?: string | null;
    callId?: string | null;
    functionCalls?: StoredFunctionCall[];
    toolEvents?: AgentToolEvent[];
    attachments?: AgentAttachment[];
    runStats?: AgentRunStats | null;
  }): StoredMessage {
    const db = getDb();
    const now = new Date().toISOString();
    const functionCallsJson = params.functionCalls?.length
      ? JSON.stringify(params.functionCalls)
      : null;
    const toolEventsJson = serializeToolEventsAndRunStats(
      params.toolEvents ?? [],
      params.runStats ?? undefined,
      params.thinking ?? undefined
    );
    const attachmentsJson = params.attachments?.length ? JSON.stringify(params.attachments) : null;
    const runStatsJson = params.runStats ? JSON.stringify(params.runStats) : null;

    const res = db
      .prepare(
        `INSERT INTO messages (
          conversation_id, role, content, thinking, call_id,
          function_calls_json, tool_events_json, attachments_json, run_stats_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        params.conversationId,
        params.role,
        params.content,
        params.thinking ?? null,
        params.callId ?? null,
        functionCallsJson,
        toolEventsJson,
        attachmentsJson,
        runStatsJson,
        now
      );
    db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(
      now,
      params.conversationId
    );
    return {
      id: Number(res.lastInsertRowid),
      conversationId: params.conversationId,
      role: params.role,
      content: params.content,
      thinking: params.thinking ?? null,
      callId: params.callId ?? null,
      functionCallsJson,
      toolEventsJson,
      attachmentsJson,
      runStatsJson,
      createdAt: new Date(now),
      pendingActions: [],
    };
  },

  rewindFromMessage(
    conversationId: number,
    messageId: number
  ): {
    restoredContent: string;
    restoredAttachments: AgentAttachment[];
  } | null {
    const db = getDb();
    const target = db
      .prepare(
        "SELECT content, attachments_json FROM messages WHERE conversation_id = ? AND id = ? AND role = 'user'"
      )
      .get(conversationId, messageId);
    if (!target) return null;
    let restoredAttachments: AgentAttachment[] = [];
    if (target.attachments_json) {
      try {
        restoredAttachments = JSON.parse(String(target.attachments_json)) as AgentAttachment[];
      } catch {
        restoredAttachments = [];
      }
    }
    db.prepare('DELETE FROM pending_actions WHERE conversation_id = ? AND message_id >= ?').run(
      conversationId,
      messageId
    );
    db.prepare('DELETE FROM messages WHERE conversation_id = ? AND id >= ?').run(
      conversationId,
      messageId
    );
    return { restoredContent: String(target.content), restoredAttachments };
  },

  createPendingAction(params: {
    conversationId: number;
    messageId: number;
    callId: string;
    toolName: string;
    toolTitle: string;
    args: Record<string, unknown>;
    preview?: Record<string, unknown> | null;
  }): StoredPendingAction {
    const now = new Date();
    const nowIso = now.toISOString();
    const expiresIso = new Date(now.getTime() + 30 * 60 * 1000).toISOString();
    const argsJson = JSON.stringify(params.args);
    const previewJson = params.preview ? JSON.stringify(params.preview) : null;
    const res = getDb()
      .prepare(
        `INSERT INTO pending_actions (
          conversation_id, message_id, call_id, tool_name, tool_title,
          args_json, preview_json, status, expires_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)`
      )
      .run(
        params.conversationId,
        params.messageId,
        params.callId,
        params.toolName,
        params.toolTitle,
        argsJson,
        previewJson,
        expiresIso,
        nowIso,
        nowIso
      );
    return {
      id: Number(res.lastInsertRowid),
      conversationId: params.conversationId,
      messageId: params.messageId,
      callId: params.callId,
      toolName: params.toolName,
      toolTitle: params.toolTitle,
      argsJson,
      previewJson,
      status: 'pending',
      resultSummary: null,
      errorMessage: null,
      expiresAt: new Date(expiresIso),
      createdAt: now,
      updatedAt: now,
    };
  },

  getPendingAction(actionId: number): StoredPendingAction | null {
    const row = getDb().prepare('SELECT * FROM pending_actions WHERE id = ?').get(actionId);
    return row ? mapPendingAction(row) : null;
  },

  /** 原子条件认领：防止并发重复执行高危确认单 */
  claimPendingAction(actionId: number): boolean {
    const nowIso = new Date().toISOString();
    const res = getDb()
      .prepare(
        "UPDATE pending_actions SET status = 'executing', updated_at = ? WHERE id = ? AND status = 'pending' AND expires_at > ?"
      )
      .run(nowIso, actionId, nowIso);
    return res.changes === 1;
  },

  updatePendingAction(
    actionId: number,
    patch: Partial<Pick<StoredPendingAction, 'status' | 'resultSummary' | 'errorMessage'>>
  ): StoredPendingAction | null {
    const existing = this.getPendingAction(actionId);
    if (!existing) return null;
    const status = patch.status !== undefined ? patch.status : existing.status;
    const resultSummary =
      patch.resultSummary !== undefined ? patch.resultSummary : existing.resultSummary;
    const errorMessage =
      patch.errorMessage !== undefined ? patch.errorMessage : existing.errorMessage;
    const nowIso = new Date().toISOString();
    getDb()
      .prepare(
        'UPDATE pending_actions SET status = ?, result_summary = ?, error_message = ?, updated_at = ? WHERE id = ?'
      )
      .run(status, resultSummary, errorMessage, nowIso, actionId);
    return this.getPendingAction(actionId);
  },

  cancelPendingActionsForConversation(conversationId: number): number[] {
    const db = getDb();
    const rows = db
      .prepare("SELECT id FROM pending_actions WHERE conversation_id = ? AND status = 'pending'")
      .all(conversationId);
    const ids = rows.map((r) => Number(r.id));
    if (ids.length > 0) {
      db.prepare(
        "UPDATE pending_actions SET status = 'cancelled', result_summary = '新对话已发起，旧待确认项自动取消', updated_at = ? WHERE conversation_id = ? AND status = 'pending'"
      ).run(new Date().toISOString(), conversationId);
    }
    return ids;
  },

  listRunStatsMessages(scopeId?: number): Array<{
    id: number;
    conversationId: number;
    conversationTitle: string;
    scopeId: number;
    content: string;
    toolEventsJson: string | null;
    runStats: AgentRunStats;
    createdAt: Date;
  }> {
    const sql =
      scopeId !== undefined
        ? `SELECT m.id, m.conversation_id, c.title AS conversation_title, c.scope_id, m.content, m.tool_events_json, m.run_stats_json, m.created_at
           FROM messages m JOIN conversations c ON m.conversation_id = c.id
           WHERE m.role = 'assistant' AND m.run_stats_json IS NOT NULL AND c.scope_id = ?
           ORDER BY m.id DESC`
        : `SELECT m.id, m.conversation_id, c.title AS conversation_title, c.scope_id, m.content, m.tool_events_json, m.run_stats_json, m.created_at
           FROM messages m JOIN conversations c ON m.conversation_id = c.id
           WHERE m.role = 'assistant' AND m.run_stats_json IS NOT NULL
           ORDER BY m.id DESC`;
    const rows = scopeId !== undefined ? getDb().prepare(sql).all(scopeId) : getDb().prepare(sql).all();
    const out: Array<{
      id: number;
      conversationId: number;
      conversationTitle: string;
      scopeId: number;
      content: string;
      toolEventsJson: string | null;
      runStats: AgentRunStats;
      createdAt: Date;
    }> = [];
    for (const r of rows) {
      try {
        out.push({
          id: Number(r.id),
          conversationId: Number(r.conversation_id),
          conversationTitle: String(r.conversation_title),
          scopeId: Number(r.scope_id),
          content: String(r.content),
          toolEventsJson: r.tool_events_json === null ? null : String(r.tool_events_json),
          runStats: JSON.parse(String(r.run_stats_json)) as AgentRunStats,
          createdAt: new Date(String(r.created_at)),
        });
      } catch {
        // ignore invalid row
      }
    }
    return out;
  },

  /** Demo 备忘表读写，供 Agent 写入/删除工具实测落库效果 */
  listDemoNotes(): DemoNote[] {
    return getDb()
      .prepare('SELECT id, title, content, created_at FROM demo_notes ORDER BY id DESC LIMIT 20')
      .all()
      .map((r) => ({
        id: Number(r.id),
        title: String(r.title),
        content: String(r.content),
        createdAt: String(r.created_at),
      }));
  },

  addDemoNote(title: string, content: string): DemoNote {
    const now = new Date().toISOString();
    const res = getDb()
      .prepare('INSERT INTO demo_notes (title, content, created_at) VALUES (?, ?, ?)')
      .run(title, content, now);
    return { id: Number(res.lastInsertRowid), title, content, createdAt: now };
  },

  clearDemoNotes(): number {
    return getDb().prepare('DELETE FROM demo_notes').run().changes;
  },
};
