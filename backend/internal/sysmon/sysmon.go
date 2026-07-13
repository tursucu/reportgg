// Package sysmon: disk/RAM ölçümü ve ingest bekçisi.
//
// Disk dolması iki kez yaşanmış tek "çökertici" senaryo (2026-07-09 timeline
// olayları). Bekçi %85'te (hysteresis: %80'de devam) YALNIZ arka plan toplu
// ingest'ini duraklatır: crawler taraması, bölgesel cold/seed worker'ları ve
// timeline backfill kuyruklaması. Kullanıcı akışları (arama, profil update,
// interaktif maç indirme) ve disk BOŞALTAN motorlar (kompaksiyon, timeline
// katla-ve-sil, agregasyon) hiçbir zaman durmaz — kullanıcı kararı 2026-07-12.
package sysmon

import (
	"context"
	"log"
	"os"
	"strconv"
	"strings"
	"sync/atomic"
	"syscall"
	"time"
)

// Status is the admin panel's system card payload.
type Status struct {
	DiskUsedPct  float64
	DiskFreeGB   float64
	DiskTotalGB  float64
	MemUsedPct   float64
	IngestPaused bool
}

// Guard toggles background-ingest pause based on disk usage.
type Guard struct {
	paused   atomic.Bool
	pauseAt  float64 // >= bu yüzdede duraklat
	resumeAt float64 // <= bu yüzdede devam et (hysteresis — eşikte titremesin)
}

func NewGuard(pauseAt float64) *Guard {
	if pauseAt <= 0 || pauseAt >= 100 {
		pauseAt = 85
	}
	return &Guard{pauseAt: pauseAt, resumeAt: pauseAt - 5}
}

// Paused reports whether background ingest should hold. Nil-safe.
func (g *Guard) Paused() bool {
	if g == nil {
		return false
	}
	return g.paused.Load()
}

// Run samples disk usage every 30s and flips the pause flag with hysteresis.
func (g *Guard) Run(ctx context.Context) {
	log.Printf("sysmon: disk bekçisi aktif (duraklat ≥%%%.0f, devam ≤%%%.0f)", g.pauseAt, g.resumeAt)
	tick := time.NewTicker(30 * time.Second)
	defer tick.Stop()
	for {
		used, _, _ := DiskUsage("/")
		if !g.paused.Load() && used >= g.pauseAt {
			g.paused.Store(true)
			log.Printf("sysmon: DİSK %%%.1f — arka plan ingest DURAKLATILDI (kullanıcı akışları sürüyor)", used)
		} else if g.paused.Load() && used <= g.resumeAt {
			g.paused.Store(false)
			log.Printf("sysmon: disk %%%.1f — arka plan ingest DEVAM EDİYOR", used)
		}
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		}
	}
}

// Snapshot returns the current system status for the admin panel.
func (g *Guard) Snapshot() Status {
	used, free, total := DiskUsage("/")
	return Status{
		DiskUsedPct:  used,
		DiskFreeGB:   float64(free) / (1 << 30),
		DiskTotalGB:  float64(total) / (1 << 30),
		MemUsedPct:   MemUsedPct(),
		IngestPaused: g.Paused(),
	}
}

// DiskUsage returns used%, free and total bytes for the path's filesystem.
func DiskUsage(path string) (usedPct float64, free, total int64) {
	var st syscall.Statfs_t
	if err := syscall.Statfs(path, &st); err != nil {
		return 0, 0, 0
	}
	total = int64(st.Blocks) * int64(st.Bsize)
	free = int64(st.Bavail) * int64(st.Bsize)
	if total > 0 {
		usedPct = float64(total-free) / float64(total) * 100
	}
	return
}

// MemUsedPct reads /proc/meminfo (Linux; konteynerde host belleğini görür).
// Darwin'de (dev) 0 döner — gösterge canlıda anlamlı.
func MemUsedPct() float64 {
	b, err := os.ReadFile("/proc/meminfo")
	if err != nil {
		return 0
	}
	var totalKB, availKB float64
	for _, line := range strings.Split(string(b), "\n") {
		f := strings.Fields(line)
		if len(f) < 2 {
			continue
		}
		v, _ := strconv.ParseFloat(f[1], 64)
		switch f[0] {
		case "MemTotal:":
			totalKB = v
		case "MemAvailable:":
			availKB = v
		}
	}
	if totalKB == 0 {
		return 0
	}
	return (totalKB - availKB) / totalKB * 100
}
