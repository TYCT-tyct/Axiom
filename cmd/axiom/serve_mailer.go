package main

import (
	"context"
	"log/slog"
	"time"

	"axiom/internal/platform/kv"
	"axiom/internal/platform/mail"
	"axiom/internal/platform/pg"
	"axiom/internal/platform/secret"
)

// mailReloadEvery is how often a node reads the SMTP configuration an administrator may have saved on another node,
// the interval the site snapshot reloads at (internal/accounts snapshot.go).
const mailReloadEvery = 30 * time.Second

// startMailer registers the mailer on the queue with the configuration in force, the stored one when an administrator
// saved one and the node's environment otherwise, and keeps it on that configuration until ctx ends: a saved change
// reaches this node within mailReloadEvery, and the node that saved it applies it at once (SetMailSettings).
func startMailer(ctx context.Context, db *pg.DB, queue *pg.Queue, env mail.Config, cache *kv.Client,
	master *secret.MasterKeys, keys *secret.Keyring, logger *slog.Logger,
) (*mail.Mailer, error) {
	load := func(ctx context.Context) (mail.Config, error) {
		return mail.Load(ctx, db, pg.PlatformScope(), keys, env)
	}
	cfg, err := load(ctx)
	if err != nil {
		return nil, err
	}
	mailer, err := mail.Register(ctx, db, queue, cfg, cache, master, logger)
	if err != nil {
		return nil, err
	}
	go mailer.Follow(ctx, mailReloadEvery, load)
	return mailer, nil
}
