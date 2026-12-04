import React, { useEffect, useState, useCallback, useRef } from "react";
import { createRoot } from "react-dom/client";
import type { ParticipantId } from "../domain/catalog";
import "./style.css";
import { Landing } from "./Landing";
import { ProjectFooter } from "./ProjectFooter";
import {
  FamilyFlow,
  Modal,
  Results,
  formatDate,
  statusLabel,
  type Data,
} from "./FamilyFlow";
import type { PublicWeek } from "../domain/engine";
class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}
async function api<T>(
  path: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
  const response = await fetch(`/api${path}`, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const value = await response.json();
  if (!response.ok)
    throw new ApiError(value.error || "Ошибка запроса", response.status);
  return value;
}
function App() {
  const [me, setMe] = useState<ParticipantId>();
  const [data, setData] = useState<Data>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [page, setPage] = useState("home");
  const [detail, setDetail] = useState<PublicWeek>();
  const latest = useRef<{ revision: number; signature: string } | undefined>(
    undefined,
  );
  const [notice, setNotice] = useState("");
  const refresh = useCallback(async () => {
    try {
      const d = await api<Data>("/state");
      const week = d.state.weeks.find((w) => w.id === d.state.currentWeekId);
      const signature = `${week?.id}:${week?.status}`;
      if (!latest.current || d.state.revision >= latest.current.revision) {
        if (latest.current && latest.current.signature !== signature)
          setNotice("Семейный план изменился. Показаны актуальные данные.");
        latest.current = { revision: d.state.revision, signature };
        setData(d);
      }
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        setMe(undefined);
        setData(undefined);
        latest.current = undefined;
      } else setError("Не удалось связаться с сервером. Проверьте соединение.");
    }
  }, []);
  useEffect(() => {
    api<{ participantId: ParticipantId }>("/auth/me")
      .then((r) => setMe(r.participantId))
      .catch((e) => {
        if (!(e instanceof ApiError && e.status === 401))
          setError("Не удалось связаться с сервером");
      })
      .finally(() => setReady(true));
  }, []);
  useEffect(() => {
    if (!me) return;
    void refresh();
    const interval = setInterval(() => {
      if (!document.hidden) void refresh();
    }, 4000);
    const focus = () => {
      if (!document.hidden) void refresh();
    };
    document.addEventListener("visibilitychange", focus);
    window.addEventListener("focus", focus);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", focus);
      window.removeEventListener("focus", focus);
    };
  }, [me, refresh]);
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Ошибка соединения");
    } finally {
      setBusy(false);
    }
  }
  const alert = error && (
    <div role="alert" className="error">
      {error} {me && <button onClick={() => void refresh()}>Повторить</button>}
    </div>
  );
  if (!ready)
    return (
      <main className="login">
        <p>Собираем семейный парламент…</p>
      </main>
    );
  if (!me)
    return (
      <Landing
        busy={busy}
        error={error}
        login={(password) =>
          run(async () => {
            const result = await api<{ participantId: ParticipantId }>(
              "/auth/login",
              "POST",
              { password },
            );
            setMe(result.participantId);
          })
        }
      />
    );
  if (!data)
    return <main className="loading">Загружаем семейные планы…{alert}</main>;
  const participant = data.participants.find((p) => p.id === me)!;
  const w = data.state.weeks.find((w) => w.id === data.state.currentWeekId);
  const activity = (id?: string) => data.activities.find((a) => a.id === id);
  const history = data.state.weeks.filter(
    (item) =>
      item.id !== w?.id || ["completed", "skipped"].includes(item.status),
  );
  const act = async (id: string, action: string, body?: unknown) => {
    setBusy(true);
    setError("");
    try {
      await api(`/weeks/${id}/${action}`, "POST", body);
      await refresh();
      return true;
    } catch (e) {
      await refresh();
      setError(e instanceof Error ? e.message : "Ошибка соединения");
      return false;
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <header>
        <a href="#" className="brand" onClick={() => setPage("home")}>
          🏡{" "}
          <span>
            Семейный
            <br />
            парламент
          </span>
        </a>
        <nav>
          {[
            ["home", "Эта неделя"],
            ["history", "История"],
            ["settings", "Настройки"],
          ].map(([id, label]) => (
            <button
              key={id}
              className={page === id ? "active" : ""}
              onClick={() => {
                setPage(id);
                setError("");
              }}
            >
              {label}
            </button>
          ))}
        </nav>
        <div className="identity">
          {participant.avatar} <span>{participant.name}</span>
        </div>
      </header>
      <main id="family-main" tabIndex={-1} className="shell">
        {alert}
        {notice && <p role="status">{notice}</p>}
        {page === "home" && w && (
          <FamilyFlow
            key={`${me}:${w.id}:${w.status}`}
            week={w}
            data={data}
            me={me}
            busy={busy}
            error={error}
            act={act}
          />
        )}
        {page === "history" && (
          <>
            <div className="eyebrow">НАШИ ОБЩИЕ ВОСПОМИНАНИЯ</div>
            <h1>Семейная история</h1>
            <div className="history">
              {[...history].reverse().map((item) => (
                <button key={item.id} onClick={() => setDetail(item)}>
                  <span className="history-emoji">
                    {activity(item.winnerActivityId)?.emoji || "📅"}
                  </span>
                  <span>
                    <strong>
                      {activity(item.winnerActivityId)?.title ||
                        "Семейная неделя"}
                    </strong>
                    <small>
                      {formatDate(item.closedSaturday || item.expectedDate)}
                    </small>
                  </span>
                  <span className="badge">{statusLabel[item.status]}</span>
                </button>
              ))}
            </div>
            {!history.length && (
              <div className="empty">Наша история только начинается 🌱</div>
            )}
          </>
        )}
        {page === "settings" && (
          <section className="settings">
            <div className="eyebrow">ТВОЁ МЕСТО В ПАРЛАМЕНТЕ</div>
            <h1>
              {participant.avatar} {participant.name}
            </h1>
            <p>Родители предлагают варианты, дочь выбирает приключение.</p>
            <button
              className="primary"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await api("/auth/logout", "POST");
                  latest.current = undefined;
                  setNotice("");
                  setData(undefined);
                  setMe(undefined);
                  setDetail(undefined);
                  setPage("home");
                })
              }
            >
              Выйти из аккаунта
            </button>
            <small>Семейный парламент · версия 2.0.0</small>
          </section>
        )}
      </main>
      <ProjectFooter />
      {detail && (
        <Modal onClose={() => setDetail(undefined)}>
          <h2 id="dialog-title">
            {formatDate(detail.closedSaturday || detail.expectedDate)}
          </h2>
          <h3>
            {activity(detail.winnerActivityId)?.title || "Семейная неделя"}
          </h3>
          {detail.winnerActivityId && (
            <p>{activity(detail.winnerActivityId)?.description}</p>
          )}
          <Results
            week={data.state.weeks.find((w) => w.id === detail.id) || detail}
            data={data}
          />
          {detail.completedAt && (
            <p>
              Проведение подтверждено:{" "}
              {new Date(detail.completedAt).toLocaleString("ru", {
                timeZone: data.timezone,
              })}
            </p>
          )}
          {detail.skippedAt && (
            <p>
              Пропуск отмечен:{" "}
              {new Date(detail.skippedAt).toLocaleString("ru", {
                timeZone: data.timezone,
              })}
            </p>
          )}
        </Modal>
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
