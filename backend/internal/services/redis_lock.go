package services

import (
	"context"
	"fmt"
	"os"
	"time"

	"github.com/redis/go-redis/v9"
	"log/slog"
)

type RedisLockService struct {
	client *redis.Client
}

func NewRedisLockService() (*RedisLockService, error) {
	redisURL := os.Getenv("REDIS_URL")
	if redisURL == "" {
		redisURL = "redis://localhost:6379"
	}

	opt, err := redis.ParseURL(redisURL)
	if err != nil {
		return nil, fmt.Errorf("failed to parse Redis URL: %w", err)
	}

	client := redis.NewClient(opt)

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := client.Ping(ctx).Err(); err != nil {
		return nil, fmt.Errorf("failed to connect to Redis: %w", err)
	}

	slog.Info("Redis lock service initialized successfully")
	return &RedisLockService{client: client}, nil
}

func (s *RedisLockService) AcquireTranscriptionLock(ctx context.Context, roomName, agentIdentity string, ttl time.Duration) (bool, error) {
	lockKey := fmt.Sprintf("transcription:lock:%s", roomName)

	result, err := s.client.SetNX(ctx, lockKey, agentIdentity, ttl).Result()
	if err != nil {
		return false, fmt.Errorf("failed to acquire lock: %w", err)
	}

	if !result {
		currentHolder, err := s.client.Get(ctx, lockKey).Result()
		if err == redis.Nil {
			return false, nil
		}
		if err != nil {
			return false, fmt.Errorf("failed to check lock holder: %w", err)
		}
		return false, fmt.Errorf("lock held by %s", currentHolder)
	}

	return true, nil
}

func (s *RedisLockService) ReleaseTranscriptionLock(ctx context.Context, roomName, agentIdentity string) error {
	lockKey := fmt.Sprintf("transcription:lock:%s", roomName)

	script := `
		if redis.call("get", KEYS[1]) == ARGV[1] then
			return redis.call("del", KEYS[1])
		else
			return 0
		end
	`

	result, err := s.client.Eval(ctx, script, []string{lockKey}, agentIdentity).Int()
	if err != nil {
		return fmt.Errorf("failed to release lock: %w", err)
	}

	if result == 0 {
		return fmt.Errorf("lock not held by this agent")
	}

	return nil
}

func (s *RedisLockService) ExtendTranscriptionLock(ctx context.Context, roomName, agentIdentity string, ttl time.Duration) error {
	lockKey := fmt.Sprintf("transcription:lock:%s", roomName)

	script := `
		if redis.call("get", KEYS[1]) == ARGV[1] then
			return redis.call("expire", KEYS[1], ARGV[2])
		else
			return 0
		end
	`

	result, err := s.client.Eval(ctx, script, []string{lockKey}, agentIdentity, int(ttl.Seconds())).Int()
	if err != nil {
		return fmt.Errorf("failed to extend lock: %w", err)
	}

	if result == 0 {
		return fmt.Errorf("lock not held by this agent")
	}

	return nil
}
