import { useState, useEffect, useRef } from "react";

function parseParams() {
  const params = new URLSearchParams(window.location.search);
  return {
    t: params.get("t") ? parseInt(params.get("t"), 10) : null,
    v: params.get("v") || null,
  };
}

function extractVideoId(url) {
  if (!url) return null;
  const patterns = [
    /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/)([a-zA-Z0-9_-]{11})/,
    /^([a-zA-Z0-9_-]{11})$/,
  ];
  for (const p of patterns) {
    const m = url.match(p);
    if (m) return m[1];
  }
  return null;
}

function formatCountdown(ms) {
  if (ms <= 0) return { display: "00:00.0", urgent: true };
  const total = Math.max(0, ms);
  const mins = Math.floor(total / 60000);
  const secs = Math.floor((total % 60000) / 1000);
  const tenths = Math.floor((total % 1000) / 100);
  return {
    display: `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${tenths}`,
    urgent: total < 5000,
  };
}

const FRAMES = ["◈", "◉", "◈", "◉"];

function FilmStrip({ frameIdx, top }) {
  return (
    <div style={{
      position: "fixed", [top ? "top" : "bottom"]: 0, left: 0, right: 0,
      height: "24px", background: "#0c1420",
      borderBottom: top ? "1px solid #1e3a50" : "none",
      borderTop: !top ? "1px solid #1e3a50" : "none",
      display: "flex", alignItems: "center",
      gap: "10px", padding: "0 14px", overflow: "hidden", zIndex: 10,
    }}>
      {Array.from({ length: 50 }).map((_, i) => (
        <div key={i} style={{
          width: "12px", height: "12px", borderRadius: "2px", flexShrink: 0,
          border: "1.5px solid #1e3a50",
          background: i % 5 === (frameIdx + (top ? 0 : 2)) % 5 ? "#5ab4e022" : "transparent",
          transition: "background 0.1s",
        }} />
      ))}
    </div>
  );
}

export default function SyncWatch() {
  const { t: urlT, v: urlV } = parseParams();

  const [mode, setMode] = useState(urlT && urlV ? "countdown" : "setup");
  const [videoUrl, setVideoUrl] = useState("");
  const [videoId, setVideoId] = useState(urlV || null);
  const [delaySeconds, setDelaySeconds] = useState(30);
  const [startTime, setStartTime] = useState(urlT || null);
  const [now, setNow] = useState(Date.now());
  const [copied, setCopied] = useState(false);
  const [generatedLink, setGeneratedLink] = useState("");
  const [fired, setFired] = useState(false);
  const [frameIdx, setFrameIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [urlError, setUrlError] = useState("");
  const [ytReady, setYtReady] = useState(false);

  const playerRef = useRef(null);
  const playerContainerRef = useRef(null);
  const audioCtxRef = useRef(null);
  const tickRef = useRef(null);

  // Load YouTube IFrame API
  useEffect(() => {
    if (!window.YT) {
      const tag = document.createElement("script");
      tag.src = "https://www.youtube.com/iframe_api";
      document.head.appendChild(tag);
    }
    window.onYouTubeIframeAPIReady = () => setYtReady(true);
    if (window.YT && window.YT.Player) setYtReady(true);
  }, []);

  // Init YouTube player in play mode
  useEffect(() => {
    if (!ytReady || !videoId || mode !== "play" || !playerContainerRef.current) return;
    if (playerRef.current) return;
    playerRef.current = new window.YT.Player(playerContainerRef.current, {
      videoId,
      playerVars: { autoplay: 1, controls: 1, rel: 0, modestbranding: 1 },
      events: { onReady: (e) => e.target.playVideo() },
    });
  }, [ytReady, videoId, mode]);

  // Tick every 100ms during countdown
  useEffect(() => {
    if (mode !== "countdown") return;
    tickRef.current = setInterval(() => {
      setNow(Date.now());
      setFrameIdx((i) => (i + 1) % FRAMES.length);
    }, 100);
    return () => clearInterval(tickRef.current);
  }, [mode]);

  // Beep + auto-fire when countdown ends
  useEffect(() => {
    if (mode !== "countdown" || !startTime) return;
    const remaining = startTime - now;
    if (remaining > 0 && remaining <= 3200) {
      const secLeft = Math.ceil(remaining / 1000);
      if ([1, 2, 3].includes(secLeft) && remaining % 1000 < 150) {
        playBeep(secLeft === 1 ? 880 : 440, 0.18);
      }
    }
    if (remaining <= 0 && !fired) {
      setFired(true);
      playBeep(1200, 0.5);
      clearInterval(tickRef.current);
      setTimeout(() => { setPlaying(true); setMode("play"); }, 80);
    }
  }, [now, startTime, fired, mode]);

  function playBeep(freq, dur) {
    try {
      if (!audioCtxRef.current)
        audioCtxRef.current = new (window.AudioContext || window.webkitAudioContext)();
      const ctx = audioCtxRef.current;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.frequency.value = freq;
      osc.type = "sine";
      gain.gain.setValueAtTime(0.3, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
      osc.start();
      osc.stop(ctx.currentTime + dur);
    } catch (e) {}
  }

  function handleCreate() {
    const id = extractVideoId(videoUrl);
    if (!id) {
      setUrlError("找不到有效的 YouTube 連結，請重新貼上");
      return;
    }
    setUrlError("");
    const t = Date.now() + delaySeconds * 1000;
    setStartTime(t);
    setVideoId(id);
    const url = `${window.location.origin}${window.location.pathname}?t=${t}&v=${id}`;
    setGeneratedLink(url);
    setMode("countdown");
    window.history.pushState({}, "", `?t=${t}&v=${id}`);
  }

  function reset() {
    if (playerRef.current) {
      try { playerRef.current.stopVideo(); } catch (e) {}
      try { playerRef.current.destroy(); } catch (e) {}
      playerRef.current = null;
    }
    setMode("setup");
    setFired(false);
    setGeneratedLink("");
    setStartTime(null);
    setVideoId(null);
    setVideoUrl("");
    setPlaying(false);
    window.history.pushState({}, "", window.location.pathname);
  }

  const remaining = startTime ? startTime - now : 0;
  const { display, urgent } = formatCountdown(remaining);
  const progress = startTime
    ? Math.max(0, Math.min(1, 1 - remaining / (delaySeconds * 1000 || 30000)))
    : 0;

  return (
    <div style={{
      minHeight: "100vh", background: "#07090f",
      display: "flex", flexDirection: "column",
      alignItems: "center", justifyContent: "center",
      fontFamily: "'Georgia', serif", color: "#dce8f0",
      padding: "40px 20px 60px", position: "relative", overflow: "hidden",
    }}>
      <div style={{
        position: "fixed", inset: 0, pointerEvents: "none",
        background: "radial-gradient(ellipse at 20% 30%, #0d1f3322 0%, transparent 55%), radial-gradient(ellipse at 80% 70%, #1a0d2422 0%, transparent 55%)",
      }} />

      <FilmStrip frameIdx={frameIdx} top />

      <div style={{ maxWidth: "500px", width: "100%", position: "relative", zIndex: 1, textAlign: "center" }}>

        <div style={{ marginBottom: "6px" }}>
          <span style={{ fontSize: "10px", letterSpacing: "6px", color: "#4a7a9b", textTransform: "uppercase" }}>◈ SyncWatch ◈</span>
        </div>

        {/* ── SETUP ── */}
        {mode === "setup" && (
          <>
            <h1 style={{ fontSize: "clamp(26px, 7vw, 42px)", fontWeight: "normal", color: "#dce8f0", marginBottom: "6px", lineHeight: 1.2 }}>
              一起看，<br /><span style={{ color: "#5ab4e0", fontStyle: "italic" }}>同一時刻</span>
            </h1>
            <p style={{ color: "#3a5a70", fontSize: "14px", marginBottom: "32px" }}>貼上 YouTube 連結，時間到自動播放</p>

            <div style={{ background: "#0c1420", border: "1px solid #1e3a50", borderRadius: "12px", padding: "24px", marginBottom: "14px", textAlign: "left" }}>
              <label style={{ fontSize: "11px", letterSpacing: "3px", color: "#4a7a9b", textTransform: "uppercase", display: "block", marginBottom: "10px" }}>YouTube 連結</label>
              <input
                type="text" value={videoUrl}
                onChange={(e) => { setVideoUrl(e.target.value); setUrlError(""); }}
                placeholder="https://www.youtube.com/watch?v=..."
                style={{
                  width: "100%", padding: "12px 14px", background: "#07090f",
                  border: `1px solid ${urlError ? "#c84040" : "#1e3a50"}`,
                  borderRadius: "8px", color: "#dce8f0", fontSize: "13px",
                  fontFamily: "monospace", outline: "none", boxSizing: "border-box",
                }}
              />
              {urlError && <p style={{ color: "#c84040", fontSize: "12px", margin: "6px 0 0" }}>{urlError}</p>}
            </div>

            <div style={{ background: "#0c1420", border: "1px solid #1e3a50", borderRadius: "12px", padding: "24px", marginBottom: "18px" }}>
              <label style={{ fontSize: "11px", letterSpacing: "3px", color: "#4a7a9b", textTransform: "uppercase", display: "block", marginBottom: "14px" }}>倒數時間</label>
              <div style={{ fontSize: "58px", color: "#5ab4e0", marginBottom: "14px", fontVariantNumeric: "tabular-nums" }}>
                {delaySeconds}<span style={{ fontSize: "20px", color: "#3a5a70" }}>秒</span>
              </div>
              <input
                type="range" min="15" max="120" step="5" value={delaySeconds}
                onChange={(e) => setDelaySeconds(Number(e.target.value))}
                style={{
                  width: "100%", WebkitAppearance: "none", height: "4px",
                  background: `linear-gradient(to right, #5ab4e0 ${((delaySeconds - 15) / 105) * 100}%, #1e3a50 ${((delaySeconds - 15) / 105) * 100}%)`,
                  borderRadius: "2px", outline: "none", cursor: "pointer",
                }}
              />
              <p style={{ fontSize: "12px", color: "#3a5a70", marginTop: "10px" }}>建議給女友 20–30 秒打開連結</p>
            </div>

            <button onClick={handleCreate} style={{
              width: "100%", padding: "16px",
              background: "linear-gradient(135deg, #2a7ab0, #1a5a90)",
              border: "none", borderRadius: "8px", color: "#dce8f0",
              fontSize: "16px", letterSpacing: "2px", cursor: "pointer",
              fontFamily: "Georgia, serif",
            }}>▶ 生成同步連結</button>
          </>
        )}

        {/* ── COUNTDOWN ── */}
        {mode === "countdown" && (
          <>
            <h2 style={{ fontSize: "13px", letterSpacing: "4px", color: "#4a7a9b", marginBottom: "28px", textTransform: "uppercase" }}>
              {generatedLink ? "把連結傳給她 →" : "準備中…"}
            </h2>

            <div style={{ position: "relative", width: "210px", height: "210px", margin: "0 auto 24px" }}>
              <svg width="210" height="210" style={{ position: "absolute", inset: 0, transform: "rotate(-90deg)" }}>
                <circle cx="105" cy="105" r="95" fill="none" stroke="#0c1420" strokeWidth="6" />
                <circle cx="105" cy="105" r="95" fill="none"
                  stroke={urgent ? "#c84040" : "#5ab4e0"} strokeWidth="6"
                  strokeDasharray={`${2 * Math.PI * 95}`}
                  strokeDashoffset={`${2 * Math.PI * 95 * (1 - progress)}`}
                  strokeLinecap="round"
                  style={{ transition: "stroke-dashoffset 0.1s linear, stroke 0.4s" }}
                />
              </svg>
              <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
                <div style={{
                  fontSize: "40px", color: urgent ? "#c84040" : "#5ab4e0",
                  fontVariantNumeric: "tabular-nums", letterSpacing: "-1px",
                  animation: urgent ? "pulse 0.4s ease-in-out infinite alternate" : "none",
                }}>{display}</div>
                <div style={{ fontSize: "10px", color: "#2a4a60", letterSpacing: "2px", marginTop: "4px" }}>
                  {FRAMES[frameIdx]} 同步倒數中
                </div>
              </div>
            </div>

            {videoId && (
              <div style={{ width: "100%", aspectRatio: "16/9", background: "#0c1420", borderRadius: "8px", overflow: "hidden", marginBottom: "18px", position: "relative" }}>
                <img src={`https://img.youtube.com/vi/${videoId}/mqdefault.jpg`} alt="thumbnail"
                  style={{ width: "100%", height: "100%", objectFit: "cover", opacity: 0.45 }} />
                <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(7,9,15,0.4)" }}>
                  <div style={{ fontSize: "38px", color: "#5ab4e0", animation: "pulse 1s ease-in-out infinite alternate" }}>⏸</div>
                  <span style={{ position: "absolute", bottom: "10px", left: 0, right: 0, textAlign: "center", fontSize: "11px", color: "#4a7a9b", letterSpacing: "2px" }}>倒數結束後自動播放</span>
                </div>
              </div>
            )}

            {generatedLink && (
              <div style={{ background: "#0c1420", border: "1px solid #1e3a50", borderRadius: "8px", padding: "16px", marginBottom: "12px" }}>
                <p style={{ fontSize: "11px", letterSpacing: "2px", color: "#4a7a9b", marginBottom: "10px" }}>📎 把這條連結傳給她</p>
                <div style={{ background: "#07090f", borderRadius: "6px", padding: "10px 14px", fontSize: "11px", color: "#5ab4e0", wordBreak: "break-all", marginBottom: "10px", textAlign: "left", fontFamily: "monospace" }}>
                  {generatedLink}
                </div>
                <button onClick={() => {
                  navigator.clipboard.writeText(generatedLink).then(() => {
                    setCopied(true);
                    setTimeout(() => setCopied(false), 2000);
                  });
                }} style={{
                  width: "100%", padding: "10px",
                  background: copied ? "#0d2a0d" : "#0c1420",
                  border: `1px solid ${copied ? "#2a7a2a" : "#1e3a50"}`,
                  borderRadius: "6px", color: copied ? "#5ae05a" : "#5ab4e0",
                  fontSize: "13px", cursor: "pointer",
                  fontFamily: "Georgia, serif", letterSpacing: "1px", transition: "all 0.3s",
                }}>
                  {copied ? "✓ 已複製！快傳給她~" : "複製連結"}
                </button>
              </div>
            )}
          </>
        )}

        {/* ── PLAY ── */}
        {mode === "play" && (
          <>
            <p style={{ fontSize: "18px", color: "#5ab4e0", marginBottom: "16px", letterSpacing: "1px" }}>♡ 正在同步播放</p>
            <div style={{ width: "100%", aspectRatio: "16/9", borderRadius: "10px", overflow: "hidden", marginBottom: "18px", border: "1px solid #1e3a50", boxShadow: "0 0 40px #5ab4e022" }}>
              <div ref={playerContainerRef} style={{ width: "100%", height: "100%" }} />
            </div>
            <p style={{ fontSize: "13px", color: "#3a5a70", marginBottom: "20px" }}>你們正在同一時刻觀看同一畫面 🎬</p>
            <button onClick={reset} style={{
              padding: "12px 32px", background: "transparent",
              border: "1px solid #1e3a50", borderRadius: "8px",
              color: "#3a5a70", fontSize: "13px", cursor: "pointer",
              fontFamily: "Georgia, serif", letterSpacing: "1px",
            }}>再來一次</button>
          </>
        )}
      </div>

      <FilmStrip frameIdx={frameIdx} top={false} />

      <style>{`
        @keyframes pulse { from { opacity:1; } to { opacity:0.4; } }
        input[type=range]::-webkit-slider-thumb {
          -webkit-appearance: none; width:18px; height:18px;
          border-radius:50%; background:#5ab4e0; cursor:pointer;
          box-shadow: 0 0 8px #5ab4e055;
        }
      `}</style>
    </div>
  );
}
