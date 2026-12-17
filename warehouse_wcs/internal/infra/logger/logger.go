package logger

import (
	"os"
	"path/filepath"
	"strings"
	"time"

	"go.uber.org/zap"
	"go.uber.org/zap/zapcore"
	"gopkg.in/natefinch/lumberjack.v2"

	"warehouse_wcs/internal/infra/config"
)

// New creates a zap.Logger with dual output: rotating JSON file (if configured) + colorized console.
func New(cfg config.LoggerConfig) *zap.Logger {
	level := parseLevel(cfg.Level)

	consoleCore := &levelColorCore{
		Core: zapcore.NewCore(
			consoleEncoder(),
			zapcore.AddSync(os.Stdout),
			level,
		),
	}

	cores := []zapcore.Core{consoleCore}

	if strings.TrimSpace(cfg.FileName) != "" {
		if dir := filepath.Dir(cfg.FileName); dir != "" && dir != "." {
			_ = os.MkdirAll(dir, 0o755)
		}
		maxSize := cfg.MaxSizeMB
		if maxSize <= 0 {
			maxSize = 50
		}
		maxBackups := cfg.MaxBackups
		if maxBackups <= 0 {
			maxBackups = 5
		}
		maxAge := cfg.MaxAgeDays
		if maxAge <= 0 {
			maxAge = 30
		}

		fileCore := zapcore.NewCore(
			jsonEncoder(),
			zapcore.AddSync(&lumberjack.Logger{
				Filename:   cfg.FileName,
				MaxSize:    maxSize,
				MaxBackups: maxBackups,
				MaxAge:     maxAge,
				Compress:   cfg.Compress,
			}),
			level,
		)
		cores = append(cores, fileCore)
	}

	return zap.New(
		zapcore.NewTee(cores...),
		zap.AddCaller(),
		zap.AddStacktrace(zapcore.ErrorLevel),
	)
}

func parseLevel(s string) zapcore.Level {
	switch strings.ToLower(strings.TrimSpace(s)) {
	case "debug":
		return zapcore.DebugLevel
	case "warn", "warning":
		return zapcore.WarnLevel
	case "error":
		return zapcore.ErrorLevel
	default:
		return zapcore.InfoLevel
	}
}

func baseEncoderConfig() zapcore.EncoderConfig {
	cfg := zap.NewProductionEncoderConfig()
	cfg.EncodeTime = func(t time.Time, enc zapcore.PrimitiveArrayEncoder) {
		enc.AppendString(t.Format("2006-01-02 15:04:05"))
	}
	cfg.TimeKey = "time"
	return cfg
}

func jsonEncoder() zapcore.Encoder {
	cfg := baseEncoderConfig()
	cfg.EncodeLevel = zapcore.CapitalLevelEncoder
	cfg.EncodeCaller = zapcore.ShortCallerEncoder
	return zapcore.NewJSONEncoder(cfg)
}

func consoleEncoder() zapcore.Encoder {
	cfg := baseEncoderConfig()
	cfg.EncodeLevel = zapcore.CapitalColorLevelEncoder
	cfg.EncodeCaller = func(caller zapcore.EntryCaller, enc zapcore.PrimitiveArrayEncoder) {
		enc.AppendString("\x1b[35m" + caller.TrimmedPath() + "\x1b[0m")
	}
	return zapcore.NewConsoleEncoder(cfg)
}

type levelColorCore struct {
	zapcore.Core
}

const (
	colorRed    = "\x1b[31m"
	colorYellow = "\x1b[33m"
	colorGreen  = "\x1b[32m"
	colorBlue   = "\x1b[34m"
	colorReset  = "\x1b[0m"
)

func (c *levelColorCore) Write(ent zapcore.Entry, fields []zapcore.Field) error {
	switch ent.Level {
	case zapcore.ErrorLevel, zapcore.DPanicLevel, zapcore.PanicLevel, zapcore.FatalLevel:
		ent.Message = colorRed + ent.Message + colorReset
	case zapcore.WarnLevel:
		ent.Message = colorYellow + ent.Message + colorReset
	case zapcore.InfoLevel:
		ent.Message = colorGreen + ent.Message + colorReset
	case zapcore.DebugLevel:
		ent.Message = colorBlue + ent.Message + colorReset
	}
	return c.Core.Write(ent, fields)
}

func (c *levelColorCore) Check(ent zapcore.Entry, ce *zapcore.CheckedEntry) *zapcore.CheckedEntry {
	if c.Enabled(ent.Level) {
		return ce.AddCore(ent, c)
	}
	return ce
}
