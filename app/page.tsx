"use client";
import { useChat } from "@ai-sdk/react";
import { getToolName, isToolUIPart } from "ai";
import { useState, type FormEvent } from "react";

const box = "border rounded p-2 w-full bg-transparent";
const button = "rounded bg-orange-600 text-white px-4 py-2";

export default function Home() {
  const [loggedIn, setLoggedIn] = useState(false);
  return loggedIn ? <Chat /> : <Auth done={() => setLoggedIn(true)} />;
}

function Auth({ done }: { done: () => void }) {
  const [mode, setMode] = useState("signup");
  const [error, setError] = useState("");

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget));
    const res = await fetch("/api/auth", {
      method: "POST",
      body: JSON.stringify({ ...data, mode }),
    });
    if (res.ok) return done();
    setError((await res.json().catch(() => null))?.error ?? "Something went wrong");
  }

  return (
    <form onSubmit={submit} className="max-w-sm mx-auto p-6 flex flex-col gap-3">
      <h1 className="text-2xl font-bold">Twiggy Genie</h1>
      <input name="email" type="email" placeholder="Email" required className={box} />
      <input name="password" type="password" placeholder="Password (8+ characters)" required className={box} />
      {mode === "signup" && (
        <>
          <input name="address" placeholder="Address" required className={box} />
          <select name="city" className={box}>
            {["Pune", "Mumbai", "Bengaluru", "Delhi", "Hyderabad", "Chennai"].map((c) => <option key={c}>{c}</option>)}
          </select>
          <select name="diet" className={box}>
            {["veg", "jain", "eggetarian", "nonveg"].map((d) => <option key={d}>{d}</option>)}
          </select>
          <input name="allergens" placeholder="Allergens, e.g. peanut, dairy" className={box} />
          <input name="budget" type="number" min="1" defaultValue="500" className={box} />
        </>
      )}
      {error && <p className="text-red-600">{error}</p>}
      <button className={button}>{mode === "signup" ? "Sign up" : "Log in"}</button>
      <button type="button" className="underline" onClick={() => setMode(mode === "signup" ? "login" : "signup")}>
        {mode === "signup" ? "I already have an account" : "Create an account"}
      </button>
    </form>
  );
}

function Chat() {
  const { messages, sendMessage, status, error } = useChat();
  const [text, setText] = useState("");
  const busy = status === "submitted" || status === "streaming";

  // Live cart: replay the tool results, the latest one wins
  let cart: { items: any[]; total: number } = { items: [], total: 0 };
  for (const part of messages.flatMap((m) => m.parts)) {
    if (!isToolUIPart(part) || part.state !== "output-available") continue;
    const data = (part.output as any)?.structuredContent;
    if (data?.items && getToolName(part) !== "track_order") cart = data;
    if (getToolName(part) === "place_order" && data?.order_id) cart = { items: [], total: 0 };
  }

  function send(e: FormEvent) {
    e.preventDefault();
    if (!text.trim() || busy) return;
    sendMessage({ text });
    setText("");
  }

  return (
    <main className="max-w-4xl mx-auto p-4 flex flex-col md:flex-row gap-4">
      <section className="flex-1 flex flex-col gap-3">
        <h1 className="text-xl font-bold">Twiggy Genie</h1>
        {messages.map((m) => (
          <div key={m.id} className="border rounded p-3">
            <b>{m.role === "user" ? "You" : "Genie"}</b>
            {m.parts.map((part, i) => {
              if (part.type === "text") return <p key={i} className="whitespace-pre-wrap">{part.text}</p>;
              if (!isToolUIPart(part)) return null;
              return (
                <details key={i} className="text-sm opacity-70">
                  <summary>🔧 {getToolName(part)} ({part.state})</summary>
                  <pre className="overflow-x-auto">
                    {JSON.stringify({ input: part.input, output: (part.output as any)?.content?.[0]?.text }, null, 2)}
                  </pre>
                </details>
              );
            })}
          </div>
        ))}
        {busy && <p>Genie is working…</p>}
        {error && <p className="text-red-600">Something went wrong: {error.message}</p>}
        <form onSubmit={send} className="flex gap-2">
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Something spicy under ₹300" className={box} />
          <button disabled={busy} className={button}>Send</button>
        </form>
      </section>
      <aside className="md:w-64 border rounded p-3 h-fit">
        <h2 className="font-bold">Cart</h2>
        {cart.items.length === 0 && <p>Empty</p>}
        {cart.items.map((i) => <p key={i.dish_id}>{i.qty} × {i.name} (₹{i.price})</p>)}
        <p className="font-bold">Total: ₹{cart.total}</p>
      </aside>
    </main>
  );
}
