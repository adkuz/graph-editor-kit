.PHONY: init build test demo lint fmt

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

lint:
	npm run lint

fmt:
	npm run format
	-npm run lint:js -- --fix
	-npm run lint:css -- --fix
	-npm run lint:html -- --fix
	npm run format
	npm run build:demo
	npm run lint
