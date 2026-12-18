.PHONY: bridge bridge-dev bridge-demo test check

bridge:
	node scripts/runtime-bridge.mjs

bridge-dev:
	node scripts/runtime-bridge.mjs --dev

bridge-demo:
	node scripts/runtime-bridge.mjs --demo

test:
	node --test scripts/runtime-bridge.test.mjs

check:
	node scripts/check-consumer.mjs
