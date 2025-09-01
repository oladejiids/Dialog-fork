package tcache

import (
	"container/list"
	"sync"
	"time"
)

type entry struct {
	key   string
	bytes []byte
	size  int
	exp   time.Time
}

type Cache struct {
	mu       sync.Mutex
	maxBytes int
	ttl      time.Duration
	ll       *list.List
	items    map[string]*list.Element
	used     int
}

func New(maxBytes int, ttl time.Duration) *Cache {
	return &Cache{maxBytes: maxBytes, ttl: ttl, ll: list.New(), items: map[string]*list.Element{}}
}

func (c *Cache) Get(key string) ([]byte, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if el, ok := c.items[key]; ok {
		en := el.Value.(*entry)
		if !en.exp.IsZero() && time.Now().After(en.exp) {
			c.remove(el)
			return nil, false
		}
		c.ll.MoveToFront(el)
		return en.bytes, true
	}
	return nil, false
}

func (c *Cache) Set(key string, b []byte) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if el, ok := c.items[key]; ok {
		en := el.Value.(*entry)
		c.used -= en.size
		en.bytes = b
		en.size = len(b)
		en.exp = expire(c.ttl)
		c.used += en.size
		c.ll.MoveToFront(el)
	} else {
		en := &entry{key: key, bytes: b, size: len(b), exp: expire(c.ttl)}
		el := c.ll.PushFront(en)
		c.items[key] = el
		c.used += en.size
	}
	c.evict()
}

func (c *Cache) remove(el *list.Element) {
	c.ll.Remove(el)
	en := el.Value.(*entry)
	delete(c.items, en.key)
	c.used -= en.size
}

func (c *Cache) evict() {
	now := time.Now()
	// remove expired first
	for el := c.ll.Back(); el != nil; {
		prev := el.Prev()
		en := el.Value.(*entry)
		if !en.exp.IsZero() && now.After(en.exp) {
			c.remove(el)
		}
		el = prev
	}
	// LRU by size
	for c.used > c.maxBytes && c.ll.Back() != nil {
		c.remove(c.ll.Back())
	}
}

func expire(ttl time.Duration) time.Time {
	if ttl <= 0 {
		return time.Time{}
	}
	return time.Now().Add(ttl)
}
