.PHONY: init build test demo

init:
	npm ci
	npm --prefix demo ci

build:
	npm run build

test:
	npm test

demo:
	npm run build:demo
	@case "$$(uname -s)" in \
		Darwin) open demo/graph-demo.html ;; \
		Linux) xdg-open demo/graph-demo.html ;; \
		*) printf '%s\n' 'Откройте demo/graph-demo.html в браузере.' ;; \
	esac
