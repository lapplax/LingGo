.PHONY: bridge bridge-dev test check

bridge:
	node scripts/runtime-bridge.mjs

bridge-dev:
	node scripts/runtime-bridge.mjs --dev

test:
	node --test scripts/runtime-bridge.test.mjs

check:
	node scripts/check-consumer.mjs
