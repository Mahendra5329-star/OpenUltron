"use client";

import { useEffect, useRef, useState } from "react";

type Msg = { role: "user" | "ultron"; text: string };
type Status = "idle" | "listening" | "thinking" | "speaking";

// Tiny silent clip, played on first tap so mobile browsers allow audio later.
const SILENT =
  "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQQAAAAAAAAA";

const LABEL: Record<Status, string> = {
  idle: "Tap the core and speak",
  listening: "Listening…",
  thinking: "Thinking…",
  speaking: "Speaking",
};

export default function Home() {
  const [messages, setMessages] = useState<Msg[]>([]);
  const [status, setStatus] = useState<Status>("idle");
  const [interim, setInterim] = useState("");
  const [error, setError] = useState("");
  const [lang, setLang] = useState<"en-IN" | "hi-IN">("en-IN");
  const [draft, setDraft] = useState("");

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const recRef = useRef<any>(null);
  const messagesRef = useRef<Msg[]>([]);
  const unlocked = useRef(false);
  const logRef = useRef<HTMLDivElement | null>(null);
  messagesRef.current = messages;

  useEffect(() => {
    const w = window as any;
    if (!(w.SpeechRecognition || w.webkitSpeechRecognition)) {
      setError("Voice input isn't supported in this browser. Use Chrome, or type below.");
    }
  }, []);

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight });
  }, [messages]);

  function unlockAudio() {
    const a = audioRef.current;
    if (!a || unlocked.current) return;
    a.src = SILENT;
    a.play().catch(() => {});
    unlocked.current = true;
  }

  function stopSpeaking() {
    audioRef.current?.pause();
    window.speechSynthesis?.cancel();
  }

  function fallbackSpeak(text: string) {
    const synth = window.speechSynthesis;
    if (!synth) {
      setStatus("idle");
      return;
    }
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang;
    u.onstart = () => setStatus("speaking");
    u.onend = () => setStatus("idle");
    u.onerror = () => setStatus("idle");
    synth.speak(u);
  }

  async function speak(text: string) {
    const a = audioRef.current;
    try {
      const res = await fetch("/api/speak", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || `Voice error ${res.status}`);
      }
      if (!a) throw new Error("Audio not ready");
      const url = URL.createObjectURL(await res.blob());
      a.src = url;
      a.onplay = () => setStatus("speaking");
      a.onended = () => {
        URL.revokeObjectURL(url);
        setStatus("idle");
      };
      a.onerror = () => setStatus("idle");
      await a.play();
    } catch (e) {
      setError(`${e instanceof Error ? e.message : "Voice failed"} Using phone voice instead.`);
      fallbackSpeak(text);
    }
  }

  async function send(text: string) {
    const clean = text.trim();
    if (!clean) return;
    setError("");
    const next: Msg[] = [...messagesRef.current, { role: "user", text: clean }];
    setMessages(next);
    setStatus("thinking");
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: next }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `Chat error ${res.status}`);
      setMessages([...next, { role: "ultron", text: data.reply }]);
      await speak(data.reply);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
      setStatus("idle");
    }
  }

  function toggleListen() {
    unlockAudio();
    if (status === "listening") {
      recRef.current?.stop();
      return;
    }
    stopSpeaking();

    const w = window as any;
    const SR = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!SR) {
      setError("Voice input isn't supported in this browser. Use Chrome, or type below.");
      return;
    }

    setError("");
    const rec = new SR();
    rec.lang = lang;
    rec.interimResults = true;
    rec.continuous = false;
    let finalText = "";

    rec.onresult = (e: any) => {
      let live = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) finalText += r[0].transcript;
        else live += r[0].transcript;
      }
      setInterim(finalText + live);
    };
    rec.onerror = (e: any) => {
      setError(
        e.error === "not-allowed"
          ? "Microphone blocked. Allow mic access for this site in your browser settings."
          : `Mic error: ${e.error}`
      );
      setStatus("idle");
    };
    rec.onend = () => {
      setInterim("");
      if (finalText.trim()) send(finalText);
      else setStatus((s) => (s === "listening" ? "idle" : s));
    };

    recRef.current = rec;
    rec.start();
    setStatus("listening");
  }

  return (
    <main className="app">
      <header>
        <span className="brand">ULTRON</span>
        <button
          className="lang"
          onClick={() => setLang((l) => (l === "en-IN" ? "hi-IN" : "en-IN"))}
          aria-label="Switch speech language"
        >
          {lang === "en-IN" ? "English" : "हिन्दी"}
        </button>
      </header>

      <section className="stage">
        <button
          className={`core ${status}`}
          onClick={toggleListen}
          aria-label="Talk to Ultron"
        />
      </section>

      <p className="status" aria-live="polite">
        {interim || LABEL[status]}
      </p>
      {error && <p className="error">{error}</p>}

      <div className="log" ref={logRef}>
        {messages.slice(-6).map((m, i) => (
          <p key={i} className={m.role}>
            {m.text}
          </p>
        ))}
      </div>

      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault();
          unlockAudio();
          stopSpeaking();
          const t = draft;
          setDraft("");
          send(t);
        }}
      >
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Or type a message"
          aria-label="Type a message"
        />
        <button type="submit">Send</button>
      </form>

      <audio ref={audioRef} />
    </main>
  );
}
