package tcache

import (
	"testing"
	"time"
)

func TestSetGet(t *testing.T) {
	c := New(1024, 0) // no expiry
	c.Set("k", []byte("abc"))
	b, ok := c.Get("k")
	if !ok || string(b) != "abc" {
		t.Fatalf("expected hit with 'abc', got ok=%v val=%q", ok, string(b))
	}
}

func TestTTLExpiry(t *testing.T) {
	c := New(1024, 20*time.Millisecond)
	c.Set("k", []byte("v"))
	if _, ok := c.Get("k"); !ok {
		t.Fatalf("expected immediate hit")
	}
	time.Sleep(25 * time.Millisecond)
	if _, ok := c.Get("k"); ok {
		t.Fatalf("expected miss after TTL")
	}
}

func TestLRUEvictionBySize(t *testing.T) {
	c := New(3, 0)
	c.Set("a", []byte{1, 2}) // used=2 [a]
	c.Set("b", []byte{1, 2}) // used=4 -> evict LRU 'a', keep [b]
	if _, ok := c.Get("a"); ok {
		t.Fatalf("expected 'a' evicted")
	}
	if _, ok := c.Get("b"); !ok {
		t.Fatalf("expected 'b' present")
	}
	// Add another to force evict 'b'
	c.Set("c", []byte{1, 2}) // used=4 -> evict LRU 'b', keep [c]
	if _, ok := c.Get("b"); ok {
		t.Fatalf("expected 'b' evicted after adding 'c'")
	}
	if _, ok := c.Get("c"); !ok {
		t.Fatalf("expected 'c' present")
	}
}
