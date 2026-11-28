package main

import (
	"crypto/sha256"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestAttachmentCache(t *testing.T) {
	t.Chdir(t.TempDir())
	if err := os.Mkdir("store", 0700); err != nil {
		t.Fatal(err)
	}
	first, err := attachmentCachePath("first", "chat", "../../document.pdf")
	if err != nil {
		t.Fatal(err)
	}
	second, err := attachmentCachePath("second", "chat", "document.pdf")
	if err != nil {
		t.Fatal(err)
	}
	if first == second || filepath.Base(filepath.Dir(first)) != "mcp-media-v2" ||
		!strings.HasSuffix(first, ".pdf") || strings.Contains(filepath.Base(first), "document") {
		t.Fatal("attachment is not confined to a message-specific filename")
	}
	payload := []byte("fixture attachment")
	digest := sha256.Sum256(payload)
	if err := saveAttachment(first, payload, digest[:]); err != nil {
		t.Fatal(err)
	}
	if ok, err := validCachedAttachment(first, digest[:]); !ok || err != nil {
		t.Fatalf("valid cached entry rejected: %v", err)
	}
	wrong := sha256.Sum256([]byte("other message"))
	if ok, err := validCachedAttachment(first, wrong[:]); ok || err != nil {
		t.Fatalf("wrong attachment accepted: %v", err)
	}
	if err := os.Symlink(first, second); err != nil {
		t.Fatal(err)
	}
	if ok, err := validCachedAttachment(second, digest[:]); ok || err == nil {
		t.Fatal("symlink accepted as an attachment")
	}
}
