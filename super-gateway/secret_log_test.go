package main

import (
	"bytes"
	"log"
	"strings"
	"testing"
)

func TestNormalizeCommandPartsDoesNotLogArguments(t *testing.T) {
	const secret = "canary-secret-91ab0e"

	var buf bytes.Buffer
	prev := log.Writer()
	log.SetOutput(&buf)
	t.Cleanup(func() { log.SetOutput(prev) })

	normalizeCommandParts([]string{"node", "dist/cli.js", "x " + secret})
	normalizeCommandParts([]string{"node dist/cli.js --access-token " + secret})
	resolveStdioCommand([]string{platformWrapper + " /app /proc/self/exe --stdio node dist/cli.js --access-token " + secret})

	if strings.Contains(buf.String(), secret) {
		t.Fatalf("log contains a command argument:\n%s", buf.String())
	}
}
