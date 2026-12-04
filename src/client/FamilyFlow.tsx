import { useEffect, useRef, useState, type ReactNode } from "react";
import type { ParticipantId } from "../domain/catalog";
import type { PublicWeek, PublicState } from "../domain/engine";
export type Activity = {
  id: string;
  title: string;
  emoji: string;
  description: string;
  shortDescription: string;
  image: string;
  active: boolean;
};
export type Data = {
  state: PublicState;
  participants: {
    id: ParticipantId;
    name: string;
    avatar: string;
    color: string;
  }[];
  activities: Activity[];
  today: string;
  timezone: string;
};
export const formatDate = (d: string) =>
  new Intl.DateTimeFormat("ru", {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(`${d}T12:00:00`));
export const statusLabel = {
  preparation: "Подготовка",
  selection: "Выбирает дочь",
  scheduled: "В планах",
  completed: "Состоялось",
  skipped: "Пропущено",
};
export function Modal({
  children,
  onClose,
}: {
  children: ReactNode;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const dialog = ref.current!;
    dialog.showModal();
    return () => {
      dialog.close();
      if (opener?.isConnected) opener.focus();
      else document.getElementById("family-main")?.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className="modal"
      aria-labelledby="dialog-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          const r = e.currentTarget.getBoundingClientRect();
          if (
            e.clientX < r.left ||
            e.clientX > r.right ||
            e.clientY < r.top ||
            e.clientY > r.bottom
          )
            onClose();
        }
      }}
    >
      <button className="close" aria-label="Закрыть" onClick={onClose}>
        ×
      </button>
      {children}
    </dialog>
  );
}
export function Results({ week: w, data }: { week: PublicWeek; data: Data }) {
  const activity = (id?: string) => data.activities.find((a) => a.id === id);
  if (w.legacy)
    return (
      <div className="results">
        <p>
          Выбор по прежним правилам
          {w.legacy.resolutionType === "guaranteed"
            ? ": гарантированное мероприятие"
            : w.legacy.resolutionType === "lottery"
              ? ": жеребьёвка"
              : w.legacy.resolutionType === "majority"
                ? ": голосование"
                : ""}
          .
        </p>
        {w.legacy.resolutionType !== "guaranteed" &&
          data.participants.map((p) => (
            <div key={p.id}>
              <span>
                {p.avatar} {p.name}
              </span>
              <strong>
                {w.legacy?.votes[p.id]
                  ? activity(w.legacy.votes[p.id])?.title
                  : w.legacy?.published
                    ? "Без голоса"
                    : "Выбор пока тайный"}
              </strong>
            </div>
          ))}
        {w.skipReason && <p>Переход на новую механику</p>}
      </div>
    );
  return (
    <div className="results">
      {w.organizerId && (
        <p>
          Варианты подготовил(а):{" "}
          <strong>
            {data.participants.find((p) => p.id === w.organizerId)?.name}
          </strong>
        </p>
      )}
      {!!w.activityIds.length && (
        <>
          <h3>Предложенные варианты</h3>
          <ol className="offered">
            {w.activityIds.map((id) => (
              <li key={id}>
                {activity(id)?.emoji} {activity(id)?.title}
                {id === w.winnerActivityId && (
                  <strong> — выбор дочери ✓</strong>
                )}
              </li>
            ))}
          </ol>
        </>
      )}
      {w.selectedAt && (
        <small>
          Выбрано:{" "}
          {new Date(w.selectedAt).toLocaleString("ru", {
            timeZone: data.timezone,
          })}
        </small>
      )}
    </div>
  );
}
export function FamilyFlow({
  week: w,
  data,
  me,
  busy,
  error,
  act,
}: {
  week: PublicWeek;
  data: Data;
  me: ParticipantId;
  busy: boolean;
  error: string;
  act: (id: string, action: string, body?: unknown) => Promise<boolean>;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<string[]>([]);
  const [selected, setSelected] = useState<Activity>();
  const [confirm, setConfirm] = useState<"skip" | "complete">();
  const parent = me !== "daughter";
  const activity = (id?: string) => data.activities.find((a) => a.id === id);
  const winner = activity(w.winnerActivityId);
  const open = ["preparation", "selection", "scheduled"].includes(w.status);
  const toggle = (id: string) =>
    setDraft((old) =>
      old.includes(id)
        ? old.filter((x) => x !== id)
        : old.length < 4
          ? [...old, id]
          : old,
    );
  const move = (index: number, delta: number) =>
    setDraft((old) => {
      const next = [...old];
      [next[index], next[index + delta]] = [next[index + delta], next[index]];
      return next;
    });
  return (
    <>
      <section className="intro">
        <div>
          <div className="eyebrow">ВРЕМЯ БЫТЬ ВМЕСТЕ</div>
          <h1>
            {w.status === "preparation"
              ? parent
                ? "Подготовим варианты?"
                : "Ждём варианты от родителей"
              : w.status === "selection"
                ? parent
                  ? "Теперь выбирает дочь"
                  : "Что будем делать в субботу?"
                : w.status === "scheduled"
                  ? "У нас есть семейный план!"
                  : "До новой семейной недели"}
          </h1>
          <p>
            {w.status === "preparation"
              ? "Мама или папа предложит несколько приключений, а дочь выберет одно."
              : w.status === "selection"
                ? "Варианты сохранятся, пока дочь не сделает свой выбор."
                : "Каждое маленькое приключение становится нашей общей историей."}
          </p>
        </div>
        <div className="date">
          <span>
            {w.scheduledDate
              ? "НАШЕ МЕРОПРИЯТИЕ"
              : open
                ? "ПЛАНИРУЕМ НА СУББОТУ"
                : "ЭТУ СУББОТУ ПРОПУСКАЕМ"}
          </span>
          <strong>{formatDate(w.closedSaturday || w.expectedDate)}</strong>
          {!w.scheduledDate && open && (
            <small>Дата закрепится после выбора</small>
          )}
        </div>
      </section>
      {w.status === "preparation" && parent && (
        <>
          {!editing ? (
            <button className="primary" onClick={() => setEditing(true)}>
              Подготовить варианты
            </button>
          ) : (
            <>
              <section className="shortlist">
                <h2>Подборка для дочери</h2>
                <p aria-live="polite">
                  Выбрано: {draft.length} из 4 · минимум 2
                </p>
                <small>
                  Черновик только на этом экране. После отправки изменить
                  варианты нельзя.
                </small>
                <ol>
                  {draft.map((id, i) => (
                    <li key={id}>
                      <span>{activity(id)?.title}</span>
                      <div className="reorder">
                        <button
                          disabled={busy || i === 0}
                          aria-label={`Раньше: ${activity(id)?.title}`}
                          onClick={() => move(i, -1)}
                        >
                          ↑
                        </button>
                        <button
                          disabled={busy || i === draft.length - 1}
                          aria-label={`Позже: ${activity(id)?.title}`}
                          onClick={() => move(i, 1)}
                        >
                          ↓
                        </button>
                        <button
                          disabled={busy}
                          aria-label={`Убрать: ${activity(id)?.title}`}
                          onClick={() => toggle(id)}
                        >
                          Убрать
                        </button>
                      </div>
                    </li>
                  ))}
                </ol>
                <button
                  className="primary"
                  disabled={busy || draft.length < 2}
                  onClick={() =>
                    void act(w.id, "propose", { activityIds: draft })
                  }
                >
                  Предложить дочери
                </button>
              </section>
              <h2>Все мероприятия</h2>
              <div className="cards">
                {data.activities
                  .filter((a) => a.active)
                  .map((a) => (
                    <article
                      className={`card ${draft.includes(a.id) ? "chosen" : ""}`}
                      key={a.id}
                    >
                      <button
                        className="card-details"
                        onClick={() => setSelected(a)}
                        aria-label={`Подробнее: ${a.title}`}
                      >
                        <div className="picture">
                          <img src={a.image} alt="" />
                        </div>
                        <div className="card-content">
                          <h3>{a.title}</h3>
                          <p>{a.shortDescription}</p>
                        </div>
                      </button>
                      <button
                        className="catalog-toggle"
                        disabled={
                          busy || (!draft.includes(a.id) && draft.length === 4)
                        }
                        aria-pressed={draft.includes(a.id)}
                        onClick={() => toggle(a.id)}
                      >
                        {draft.includes(a.id) ? "Убрать" : "Добавить"}:{" "}
                        {a.title}
                      </button>
                    </article>
                  ))}
              </div>
            </>
          )}
        </>
      )}
      {w.status === "selection" && (
        <>
          {parent && <Results week={w} data={data} />}
          <div className={`cards ${!parent ? "child-cards" : ""}`}>
            {w.activityIds.map((id) => {
              const a = activity(id)!;
              return (
                <button
                  className="card"
                  key={id}
                  onClick={() => setSelected(a)}
                >
                  <div className="picture">
                    <img src={a.image} alt="" />
                  </div>
                  <div className="card-content">
                    <h3>{a.title}</h3>
                  </div>
                </button>
              );
            })}
          </div>
        </>
      )}
      {w.status === "scheduled" && winner && (
        <section className="winner">
          <img src={winner.image} alt="" />
          <div>
            <div className="eyebrow">
              {w.format === "legacy" ? "СЕМЕЙНЫЙ ПЛАН" : "ВЫБОР ДОЧЕРИ"}
            </div>
            <h2>{winner.title}</h2>
            <p>{winner.description}</p>
            <Results week={w} data={data} />
            {parent && (
              <>
                <button
                  className="primary"
                  disabled={busy || w.scheduledDate! > data.today}
                  onClick={() => setConfirm("complete")}
                >
                  Событие состоялось
                </button>
                {w.scheduledDate! > data.today && (
                  <small>
                    Подтвердить можно с {formatDate(w.scheduledDate!)}
                  </small>
                )}
              </>
            )}
          </div>
        </section>
      )}
      {!open && (
        <section className="empty">
          <h2>
            {w.status === "completed"
              ? "Ещё одно тёплое воспоминание"
              : "Эту неделю пропускаем"}
          </h2>
          <p>
            Новые варианты можно будет подготовить с{" "}
            {formatDate(w.closedSaturday!)} — уже на следующую субботу.
          </p>
          <Results week={w} data={data} />
        </section>
      )}
      {parent && open && (
        <button
          className="subtle"
          disabled={busy}
          onClick={() => setConfirm("skip")}
        >
          Пропустить эту неделю
        </button>
      )}
      {(selected || confirm) && (
        <Modal
          onClose={() => {
            if (!busy) {
              setSelected(undefined);
              setConfirm(undefined);
            }
          }}
        >
          {selected && (
            <>
              <img src={selected.image} alt="" />
              <h2 id="dialog-title">{selected.title}</h2>
              <p>{selected.description}</p>
              {!parent && w.status === "selection" && (
                <>
                  <p>Ура! В субботу мы будем: {selected.title}!</p>
                  <p>{formatDate(w.expectedDate)}</p>
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() =>
                      void act(w.id, "choose", { activityId: selected.id })
                    }
                  >
                    Выбираю!
                  </button>
                </>
              )}
              <button disabled={busy} onClick={() => setSelected(undefined)}>
                Назад
              </button>
            </>
          )}
          {confirm && (
            <>
              <h2 id="dialog-title">
                {confirm === "complete"
                  ? "Событие состоялось?"
                  : "Пропустить эту неделю?"}
              </h2>
              <p>
                {confirm === "complete"
                  ? "Сохраним мероприятие в семейной истории."
                  : "Вернуть этот выбор будет нельзя. Новая подборка будет для следующей доступной субботы."}
              </p>
              <button
                className="primary"
                disabled={busy}
                onClick={() => void act(w.id, confirm)}
              >
                Да, подтверждаю
              </button>
              <button disabled={busy} onClick={() => setConfirm(undefined)}>
                Назад
              </button>
            </>
          )}
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
        </Modal>
      )}
    </>
  );
}
