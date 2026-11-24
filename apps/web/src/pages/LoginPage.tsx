import { useState, type FormEvent } from "react";
import { useAuth } from "../auth";

export function LoginPage() {
  const { login } = useAuth();
  const [email, setEmail] = useState("admin@bank.local");
  const [password, setPassword] = useState("Rahasia123!");
  const [error, setError] = useState("");

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    try {
      await login(email, password);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <form className="card login" onSubmit={submit}>
      <h1>Masuk</h1>
      <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" />
      <input value={password} onChange={(e) => setPassword(e.target.value)} type="password" placeholder="Password" />
      {error && <p className="error">{error}</p>}
      <button type="submit" style={{ width: "100%" }}>
        Masuk
      </button>
      <p className="muted small">Akun contoh: admin@bank.local, editor@bank.local, user@bank.local (password Rahasia123!)</p>
    </form>
  );
}
