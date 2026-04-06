package services

import (
	"bytes"
	"context"
	"errors"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"golang.org/x/net/html"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

var (
	errInvalidURL         = errors.New("invalid url")
	errUnsafeURL          = errors.New("unsafe url")
	defaultDeniedPrefixes = []netip.Prefix{
		netip.MustParsePrefix("0.0.0.0/8"),
		netip.MustParsePrefix("10.0.0.0/8"),
		netip.MustParsePrefix("100.64.0.0/10"),
		netip.MustParsePrefix("127.0.0.0/8"),
		netip.MustParsePrefix("169.254.0.0/16"),
		netip.MustParsePrefix("172.16.0.0/12"),
		netip.MustParsePrefix("192.0.0.0/24"),
		netip.MustParsePrefix("192.0.2.0/24"),
		netip.MustParsePrefix("192.168.0.0/16"),
		netip.MustParsePrefix("198.18.0.0/15"),
		netip.MustParsePrefix("198.51.100.0/24"),
		netip.MustParsePrefix("203.0.113.0/24"),
		netip.MustParsePrefix("224.0.0.0/4"),
		netip.MustParsePrefix("240.0.0.0/4"),
		netip.MustParsePrefix("::/128"),
		netip.MustParsePrefix("::1/128"),
		netip.MustParsePrefix("fc00::/7"),
		netip.MustParsePrefix("fe80::/10"),
		netip.MustParsePrefix("ff00::/8"),
	}
)

type LinkPreviewConfig struct {
	MaxPreviews    int
	MaxParsedURLs  int
	RequestTimeout time.Duration
	MaxBodyBytes   int64
	CacheTTL       time.Duration
	CacheErrorTTL  time.Duration
	MaxRedirects   int
	MaxConcurrency int
}

type LinkPreviewService struct {
	db             *gorm.DB
	client         *http.Client
	resolver       *net.Resolver
	maxPreviews    int
	maxParsedURLs  int
	requestTimeout time.Duration
	maxBodyBytes   int64
	cacheTTL       time.Duration
	cacheErrorTTL  time.Duration
	maxConcurrency int
}

type previewCandidate struct {
	URL           string
	NormalizedURL string
}

type htmlMetadata struct {
	Title              string
	MetaDescription    string
	OGTitle            string
	OGDescription      string
	OGSiteName         string
	OGImage            string
	TwitterTitle       string
	TwitterDescription string
	TwitterImage       string
	Favicon            string
}

func NewLinkPreviewService(db *gorm.DB, cfg *LinkPreviewConfig) *LinkPreviewService {
	conf := &LinkPreviewConfig{
		MaxPreviews:    3,
		MaxParsedURLs:  10,
		RequestTimeout: 2 * time.Second,
		MaxBodyBytes:   1024 * 1024,
		CacheTTL:       24 * time.Hour,
		CacheErrorTTL:  1 * time.Hour,
		MaxRedirects:   3,
		MaxConcurrency: 4,
	}
	if cfg != nil {
		if cfg.MaxPreviews > 0 {
			conf.MaxPreviews = cfg.MaxPreviews
		}
		if cfg.MaxParsedURLs > 0 {
			conf.MaxParsedURLs = cfg.MaxParsedURLs
		}
		if cfg.RequestTimeout > 0 {
			conf.RequestTimeout = cfg.RequestTimeout
		}
		if cfg.MaxBodyBytes > 0 {
			conf.MaxBodyBytes = cfg.MaxBodyBytes
		}
		if cfg.CacheTTL > 0 {
			conf.CacheTTL = cfg.CacheTTL
		}
		if cfg.CacheErrorTTL > 0 {
			conf.CacheErrorTTL = cfg.CacheErrorTTL
		}
		if cfg.MaxRedirects > 0 {
			conf.MaxRedirects = cfg.MaxRedirects
		}
		if cfg.MaxConcurrency > 0 {
			conf.MaxConcurrency = cfg.MaxConcurrency
		}
	}

	svc := &LinkPreviewService{
		db:             db,
		resolver:       net.DefaultResolver,
		maxPreviews:    conf.MaxPreviews,
		maxParsedURLs:  conf.MaxParsedURLs,
		requestTimeout: conf.RequestTimeout,
		maxBodyBytes:   conf.MaxBodyBytes,
		cacheTTL:       conf.CacheTTL,
		cacheErrorTTL:  conf.CacheErrorTTL,
		maxConcurrency: conf.MaxConcurrency,
	}

	svc.client = &http.Client{
		Timeout: conf.RequestTimeout,
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if len(via) >= conf.MaxRedirects {
				return errors.New("too many redirects")
			}
			if err := svc.ensureSafeURL(context.Background(), req.URL); err != nil {
				return err
			}
			return nil
		},
	}

	return svc
}

// ResolveTextFromCache returns snapshots available from cache and whether refresh work is needed.
func (s *LinkPreviewService) ResolveTextFromCache(ctx context.Context, text string) ([]models.LinkPreview, bool, error) {
	candidates := s.extractCandidatesFromText(text)
	return s.resolveFromCache(ctx, candidates)
}

// ResolveText resolves previews for URLs in text, using cache first and network for misses/expired entries.
func (s *LinkPreviewService) ResolveText(ctx context.Context, text string) ([]models.LinkPreview, error) {
	candidates := s.extractCandidatesFromText(text)
	return s.resolveCandidates(ctx, candidates)
}

// ResolveURLs resolves previews for explicit URL values.
func (s *LinkPreviewService) ResolveURLs(ctx context.Context, urls []string) ([]models.LinkPreview, error) {
	candidates := s.extractCandidatesFromURLs(urls)
	return s.resolveCandidates(ctx, candidates)
}

func (s *LinkPreviewService) resolveFromCache(ctx context.Context, candidates []previewCandidate) ([]models.LinkPreview, bool, error) {
	if len(candidates) == 0 {
		return nil, false, nil
	}
	cacheByURL, err := s.loadCacheByNormalizedURL(ctx, candidates)
	if err != nil {
		return nil, false, err
	}

	now := time.Now().UTC()
	previews := make([]models.LinkPreview, 0, len(candidates))
	hasMissing := false

	for _, candidate := range candidates {
		cache, ok := cacheByURL[candidate.NormalizedURL]
		if !ok {
			hasMissing = true
			continue
		}
		if strings.ToLower(cache.Status) != "ok" {
			hasMissing = true
			continue
		}
		preview := cacheToPreview(cache)
		previews = append(previews, preview)
		if cache.ExpiresAt.Before(now) {
			hasMissing = true
		}
	}

	return previews, hasMissing, nil
}

func (s *LinkPreviewService) resolveCandidates(ctx context.Context, candidates []previewCandidate) ([]models.LinkPreview, error) {
	if len(candidates) == 0 {
		return nil, nil
	}

	cacheByURL, err := s.loadCacheByNormalizedURL(ctx, candidates)
	if err != nil {
		return nil, err
	}

	now := time.Now().UTC()
	ordered := make([]models.LinkPreview, 0, len(candidates))
	toFetch := make([]previewCandidate, 0, len(candidates))
	seenFetch := make(map[string]struct{}, len(candidates))

	for _, candidate := range candidates {
		cache, ok := cacheByURL[candidate.NormalizedURL]
		if ok && strings.ToLower(cache.Status) == "ok" {
			ordered = append(ordered, cacheToPreview(cache))
			if cache.ExpiresAt.Before(now) {
				if _, exists := seenFetch[candidate.NormalizedURL]; !exists {
					seenFetch[candidate.NormalizedURL] = struct{}{}
					toFetch = append(toFetch, candidate)
				}
			}
			continue
		}

		if _, exists := seenFetch[candidate.NormalizedURL]; !exists {
			seenFetch[candidate.NormalizedURL] = struct{}{}
			toFetch = append(toFetch, candidate)
		}
	}

	if len(toFetch) == 0 {
		return ordered, nil
	}

	fresh := s.fetchCandidates(ctx, toFetch)
	freshByNorm := make(map[string]models.LinkPreview, len(fresh))
	for _, preview := range fresh {
		freshByNorm[preview.NormalizedURL] = preview
	}

	merged := make([]models.LinkPreview, 0, len(candidates))
	for _, candidate := range candidates {
		if freshPreview, ok := freshByNorm[candidate.NormalizedURL]; ok {
			merged = append(merged, freshPreview)
			continue
		}

		cache, ok := cacheByURL[candidate.NormalizedURL]
		if ok && strings.ToLower(cache.Status) == "ok" {
			merged = append(merged, cacheToPreview(cache))
		}
	}

	return merged, nil
}

func (s *LinkPreviewService) fetchCandidates(ctx context.Context, candidates []previewCandidate) []models.LinkPreview {
	if len(candidates) == 0 {
		return nil
	}

	type result struct {
		index   int
		preview *models.LinkPreview
	}

	sem := make(chan struct{}, s.maxConcurrency)
	results := make(chan result, len(candidates))
	var wg sync.WaitGroup

	for idx, candidate := range candidates {
		wg.Add(1)
		go func(i int, c previewCandidate) {
			defer wg.Done()
			sem <- struct{}{}
			defer func() { <-sem }()

			fetchCtx, cancel := context.WithTimeout(ctx, s.requestTimeout)
			defer cancel()

			preview, err := s.fetchPreview(fetchCtx, c)
			if err != nil {
				slog.Debug("link preview fetch failed", "url", c.URL, "error", err)
				s.persistErrorCache(context.Background(), c, err)
				results <- result{index: i}
				return
			}

			s.persistSuccessCache(context.Background(), c, *preview)
			results <- result{index: i, preview: preview}
		}(idx, candidate)
	}

	wg.Wait()
	close(results)

	ordered := make([]*models.LinkPreview, len(candidates))
	for res := range results {
		ordered[res.index] = res.preview
	}

	out := make([]models.LinkPreview, 0, len(candidates))
	for _, preview := range ordered {
		if preview == nil {
			continue
		}
		out = append(out, *preview)
	}
	return out
}

func (s *LinkPreviewService) fetchPreview(ctx context.Context, candidate previewCandidate) (*models.LinkPreview, error) {
	parsed, err := url.Parse(candidate.URL)
	if err != nil {
		return nil, errInvalidURL
	}
	if err := s.ensureSafeURL(ctx, parsed); err != nil {
		return nil, err
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, candidate.URL, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "AscentsDialogLinkPreview/1.0")
	req.Header.Set("Accept", "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8")

	resp, err := s.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	if resp.Request != nil && resp.Request.URL != nil {
		if err := s.ensureSafeURL(ctx, resp.Request.URL); err != nil {
			return nil, err
		}
	}

	if resp.StatusCode < 200 || resp.StatusCode >= 400 {
		return nil, errors.New("non-success status")
	}

	body, err := io.ReadAll(io.LimitReader(resp.Body, s.maxBodyBytes))
	if err != nil {
		return nil, err
	}

	finalURL := candidate.URL
	if resp.Request != nil && resp.Request.URL != nil {
		finalURL = resp.Request.URL.String()
	}
	finalParsed, err := url.Parse(finalURL)
	if err != nil {
		return nil, err
	}

	contentType := strings.TrimSpace(strings.Split(resp.Header.Get("Content-Type"), ";")[0])
	metadata := parseHTMLMetadata(body, finalParsed)

	title := firstNonEmpty(metadata.OGTitle, metadata.TwitterTitle, metadata.Title)
	if title == "" {
		title = finalParsed.Hostname()
	}
	description := firstNonEmpty(metadata.OGDescription, metadata.TwitterDescription, metadata.MetaDescription)
	siteName := firstNonEmpty(metadata.OGSiteName, finalParsed.Hostname())
	thumbnail := firstNonEmpty(metadata.OGImage, metadata.TwitterImage)

	provider := finalParsed.Hostname()
	favicon := metadata.Favicon
	if favicon == "" {
		favicon = resolveURL(finalParsed, "/favicon.ico")
	}

	now := time.Now().UTC()
	expires := now.Add(s.cacheTTL)

	preview := models.LinkPreview{
		URL:           finalURL,
		NormalizedURL: candidate.NormalizedURL,
		Title:         stringPtrOrNil(title),
		Description:   stringPtrOrNil(description),
		SiteName:      stringPtrOrNil(siteName),
		ThumbnailURL:  stringPtrOrNil(thumbnail),
		FaviconURL:    stringPtrOrNil(favicon),
		ContentType:   stringPtrOrNil(contentType),
		Provider:      stringPtrOrNil(provider),
		FetchedAt:     &now,
		ExpiresAt:     &expires,
	}

	return &preview, nil
}

func (s *LinkPreviewService) ensureSafeURL(ctx context.Context, parsed *url.URL) error {
	if parsed == nil {
		return errInvalidURL
	}

	scheme := strings.ToLower(strings.TrimSpace(parsed.Scheme))
	if scheme != "http" && scheme != "https" {
		return errInvalidURL
	}

	host := strings.TrimSpace(parsed.Hostname())
	if host == "" {
		return errInvalidURL
	}
	if strings.EqualFold(host, "localhost") || strings.HasSuffix(strings.ToLower(host), ".local") {
		return errUnsafeURL
	}

	if ip := net.ParseIP(host); ip != nil {
		if !isAllowedPublicIP(ip) {
			return errUnsafeURL
		}
		return nil
	}

	resolveCtx, cancel := context.WithTimeout(ctx, 1500*time.Millisecond)
	defer cancel()

	addrs, err := s.resolver.LookupIPAddr(resolveCtx, host)
	if err != nil || len(addrs) == 0 {
		return errUnsafeURL
	}

	for _, addr := range addrs {
		if !isAllowedPublicIP(addr.IP) {
			return errUnsafeURL
		}
	}

	return nil
}

func (s *LinkPreviewService) persistSuccessCache(ctx context.Context, candidate previewCandidate, preview models.LinkPreview) {
	fetchedAt := time.Now().UTC()
	expiresAt := fetchedAt.Add(s.cacheTTL)
	if preview.FetchedAt != nil {
		fetchedAt = preview.FetchedAt.UTC()
	}
	if preview.ExpiresAt != nil {
		expiresAt = preview.ExpiresAt.UTC()
	}

	cache := models.URLPreviewCache{
		NormalizedURL: candidate.NormalizedURL,
		URL:           preview.URL,
		Title:         preview.Title,
		Description:   preview.Description,
		SiteName:      preview.SiteName,
		ThumbnailURL:  preview.ThumbnailURL,
		FaviconURL:    preview.FaviconURL,
		ContentType:   preview.ContentType,
		Provider:      preview.Provider,
		Status:        "ok",
		Error:         nil,
		FetchedAt:     fetchedAt,
		ExpiresAt:     expiresAt,
	}
	if err := s.upsertCache(ctx, cache); err != nil {
		slog.Debug("failed to persist link preview cache", "normalized_url", candidate.NormalizedURL, "error", err)
	}
}

func (s *LinkPreviewService) persistErrorCache(ctx context.Context, candidate previewCandidate, fetchErr error) {
	now := time.Now().UTC()
	msg := strings.TrimSpace(fetchErr.Error())
	if msg == "" {
		msg = "preview fetch failed"
	}
	cache := models.URLPreviewCache{
		NormalizedURL: candidate.NormalizedURL,
		URL:           candidate.URL,
		Status:        "error",
		Error:         &msg,
		FetchedAt:     now,
		ExpiresAt:     now.Add(s.cacheErrorTTL),
	}
	if err := s.upsertCache(ctx, cache); err != nil {
		slog.Debug("failed to persist failed link preview cache", "normalized_url", candidate.NormalizedURL, "error", err)
	}
}

func (s *LinkPreviewService) upsertCache(ctx context.Context, cache models.URLPreviewCache) error {
	return s.db.WithContext(ctx).Clauses(clause.OnConflict{
		Columns: []clause.Column{{Name: "normalized_url"}},
		DoUpdates: clause.AssignmentColumns([]string{
			"url",
			"title",
			"description",
			"site_name",
			"thumbnail_url",
			"favicon_url",
			"content_type",
			"provider",
			"status",
			"error",
			"fetched_at",
			"expires_at",
			"updated_at",
		}),
	}).Create(&cache).Error
}

func (s *LinkPreviewService) extractCandidatesFromText(text string) []previewCandidate {
	urls := extractURLsFromText(text, s.maxParsedURLs)
	return s.extractCandidatesFromURLs(urls)
}

func (s *LinkPreviewService) extractCandidatesFromURLs(urls []string) []previewCandidate {
	if len(urls) == 0 {
		return nil
	}

	candidates := make([]previewCandidate, 0, len(urls))
	seen := make(map[string]struct{}, len(urls))
	for _, raw := range urls {
		trimmed := strings.TrimSpace(raw)
		if trimmed == "" {
			continue
		}
		normalized, err := normalizePreviewURL(trimmed)
		if err != nil {
			continue
		}
		if _, ok := seen[normalized]; ok {
			continue
		}
		seen[normalized] = struct{}{}
		candidates = append(candidates, previewCandidate{
			URL:           trimmed,
			NormalizedURL: normalized,
		})
		if len(candidates) >= s.maxPreviews {
			break
		}
	}
	return candidates
}

func (s *LinkPreviewService) loadCacheByNormalizedURL(ctx context.Context, candidates []previewCandidate) (map[string]models.URLPreviewCache, error) {
	if len(candidates) == 0 {
		return map[string]models.URLPreviewCache{}, nil
	}
	keys := make([]string, 0, len(candidates))
	for _, candidate := range candidates {
		keys = append(keys, candidate.NormalizedURL)
	}

	var rows []models.URLPreviewCache
	if err := s.db.WithContext(ctx).Where("normalized_url IN ?", keys).Find(&rows).Error; err != nil {
		return nil, err
	}

	cacheByURL := make(map[string]models.URLPreviewCache, len(rows))
	for _, row := range rows {
		cacheByURL[row.NormalizedURL] = row
	}
	return cacheByURL, nil
}

func parseHTMLMetadata(body []byte, docURL *url.URL) htmlMetadata {
	metadata := htmlMetadata{}
	if len(body) == 0 {
		return metadata
	}

	baseURL := docURL
	tokenizer := html.NewTokenizer(bytes.NewReader(body))
	inTitle := false

	for {
		tokenType := tokenizer.Next()
		switch tokenType {
		case html.ErrorToken:
			return metadata
		case html.TextToken:
			if inTitle && metadata.Title == "" {
				title := strings.TrimSpace(string(tokenizer.Text()))
				if title != "" {
					metadata.Title = title
				}
			}
		case html.StartTagToken, html.SelfClosingTagToken:
			token := tokenizer.Token()
			tag := strings.ToLower(token.Data)
			attrs := make(map[string]string, len(token.Attr))
			for _, attr := range token.Attr {
				attrs[strings.ToLower(strings.TrimSpace(attr.Key))] = strings.TrimSpace(attr.Val)
			}

			switch tag {
			case "title":
				inTitle = true
			case "base":
				href := strings.TrimSpace(attrs["href"])
				if href != "" && baseURL != nil {
					if parsed, err := baseURL.Parse(href); err == nil {
						baseURL = parsed
					}
				}
			case "meta":
				key := strings.ToLower(firstNonEmpty(attrs["property"], attrs["name"]))
				content := strings.TrimSpace(attrs["content"])
				if content == "" {
					continue
				}
				switch key {
				case "og:title":
					metadata.OGTitle = firstNonEmpty(metadata.OGTitle, content)
				case "og:description":
					metadata.OGDescription = firstNonEmpty(metadata.OGDescription, content)
				case "og:site_name":
					metadata.OGSiteName = firstNonEmpty(metadata.OGSiteName, content)
				case "og:image":
					metadata.OGImage = firstNonEmpty(metadata.OGImage, resolveURL(baseURL, content))
				case "twitter:title":
					metadata.TwitterTitle = firstNonEmpty(metadata.TwitterTitle, content)
				case "twitter:description":
					metadata.TwitterDescription = firstNonEmpty(metadata.TwitterDescription, content)
				case "twitter:image":
					metadata.TwitterImage = firstNonEmpty(metadata.TwitterImage, resolveURL(baseURL, content))
				case "description":
					metadata.MetaDescription = firstNonEmpty(metadata.MetaDescription, content)
				}
			case "link":
				rel := strings.ToLower(strings.TrimSpace(attrs["rel"]))
				href := strings.TrimSpace(attrs["href"])
				if href == "" {
					continue
				}
				if strings.Contains(rel, "icon") && metadata.Favicon == "" {
					metadata.Favicon = resolveURL(baseURL, href)
				}
			}
		case html.EndTagToken:
			token := tokenizer.Token()
			if strings.EqualFold(token.Data, "title") {
				inTitle = false
			}
		}
	}
}

func extractURLsFromText(text string, max int) []string {
	if max <= 0 {
		return nil
	}
	text = strings.TrimSpace(text)
	if text == "" {
		return nil
	}

	parts := strings.FieldsFunc(text, func(r rune) bool {
		return r == '\n' || r == '\r' || r == '\t' || r == ' '
	})

	out := make([]string, 0, max)
	for _, part := range parts {
		cleaned := trimURLPunctuation(part)
		if cleaned == "" {
			continue
		}
		lower := strings.ToLower(cleaned)
		if !(strings.HasPrefix(lower, "http://") || strings.HasPrefix(lower, "https://")) {
			continue
		}
		out = append(out, cleaned)
		if len(out) >= max {
			break
		}
	}
	return out
}

func normalizePreviewURL(raw string) (string, error) {
	parsed, err := url.Parse(strings.TrimSpace(raw))
	if err != nil {
		return "", errInvalidURL
	}
	scheme := strings.ToLower(parsed.Scheme)
	if scheme != "http" && scheme != "https" {
		return "", errInvalidURL
	}
	if parsed.Hostname() == "" {
		return "", errInvalidURL
	}

	parsed.Scheme = scheme
	parsed.Host = strings.ToLower(strings.TrimSpace(parsed.Host))
	parsed.Fragment = ""

	if parsed.Path == "" {
		parsed.Path = "/"
	}

	host := parsed.Hostname()
	port := parsed.Port()
	if (scheme == "http" && port == "80") || (scheme == "https" && port == "443") {
		parsed.Host = host
	}

	query := parsed.Query()
	if len(query) > 0 {
		keys := make([]string, 0, len(query))
		for key := range query {
			keys = append(keys, key)
		}
		sort.Strings(keys)
		normalized := url.Values{}
		for _, key := range keys {
			values := append([]string(nil), query[key]...)
			sort.Strings(values)
			for _, value := range values {
				normalized.Add(key, value)
			}
		}
		parsed.RawQuery = normalized.Encode()
	}

	return parsed.String(), nil
}

func cacheToPreview(cache models.URLPreviewCache) models.LinkPreview {
	fetchedAt := cache.FetchedAt.UTC()
	expiresAt := cache.ExpiresAt.UTC()
	return models.LinkPreview{
		URL:           cache.URL,
		NormalizedURL: cache.NormalizedURL,
		Title:         cache.Title,
		Description:   cache.Description,
		SiteName:      cache.SiteName,
		ThumbnailURL:  cache.ThumbnailURL,
		FaviconURL:    cache.FaviconURL,
		ContentType:   cache.ContentType,
		Provider:      cache.Provider,
		FetchedAt:     &fetchedAt,
		ExpiresAt:     &expiresAt,
	}
}

func trimURLPunctuation(value string) string {
	value = strings.TrimSpace(value)
	if value == "" {
		return value
	}
	return strings.TrimRight(value, ".,!?;:)]}\"'")
}

func resolveURL(base *url.URL, target string) string {
	target = strings.TrimSpace(target)
	if target == "" {
		return ""
	}
	if base == nil {
		return target
	}
	parsed, err := base.Parse(target)
	if err != nil {
		return target
	}
	return parsed.String()
}

func firstNonEmpty(values ...string) string {
	for _, value := range values {
		trimmed := strings.TrimSpace(value)
		if trimmed != "" {
			return trimmed
		}
	}
	return ""
}

func stringPtrOrNil(value string) *string {
	trimmed := strings.TrimSpace(value)
	if trimmed == "" {
		return nil
	}
	return &trimmed
}

func isAllowedPublicIP(ip net.IP) bool {
	if ip == nil {
		return false
	}

	addr, ok := netip.AddrFromSlice(ip)
	if !ok {
		return false
	}
	addr = addr.Unmap()

	if !addr.IsValid() || addr.IsLoopback() || addr.IsMulticast() || addr.IsPrivate() || addr.IsUnspecified() {
		return false
	}

	for _, denied := range defaultDeniedPrefixes {
		if denied.Contains(addr) {
			return false
		}
	}
	return true
}
