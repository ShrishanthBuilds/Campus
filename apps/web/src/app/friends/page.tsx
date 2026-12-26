"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import type { AuthenticatedUser } from "@smartcampus/contracts";
import {
  createPersonalReminder,
  createStudentGroup,
  decideFriendRequest,
  fetchCurrentUser,
  fetchFriendsOverview,
  fetchGroupMessages,
  searchStudents,
  sendFriendRequest,
  sendGroupMessage,
  type FriendsOverviewPayload,
  type FriendUserDto,
} from "../../lib/api";
import { LoadingScreen } from "../../components/LoadingScreen";

export default function FriendsAndGroupsPage() {
  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [data, setData] = useState<FriendsOverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  const [searchResults, setSearchResults] = useState<FriendUserDto[]>([]);

  const [groupName, setGroupName] = useState("");
  const [groupDesc, setGroupDesc] = useState("");
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>([]);

  const [activeGroupId, setActiveGroupId] = useState<string | null>(null);
  const [messages, setMessages] = useState<
    Array<{
      id: string;
      body: string;
      reminderAt: string | null;
      createdAt: string;
      sender: { id: string; displayName: string | null; publicCode: string | null };
    }>
  >([]);
  const [msgText, setMsgText] = useState("");
  const [msgReminderAt, setMsgReminderAt] = useState("");

  const [remTitle, setRemTitle] = useState("");
  const [remTime, setRemTime] = useState("");

  async function refresh() {
    const res = await fetchFriendsOverview();
    if (res.ok) setData(res.data);
    else setError(res.error.message);
  }

  useEffect(() => {
    let active = true;
    async function init() {
      const me = await fetchCurrentUser();
      if (!active) return;
      if (!me.ok) {
        setUser(null);
        setLoading(false);
        return;
      }
      setUser(me.data.user);
      if (me.data.user.role === "student") {
        const res = await fetchFriendsOverview();
        if (!active) return;
        if (res.ok) setData(res.data);
        else setError(res.error.message);
      }
      setLoading(false);
    }
    void init();
    return () => {
      active = false;
    };
  }, []);

  if (loading) return <LoadingScreen message="Loading student friends & groups..." />;

  if (!user) {
    return (
      <div className="card stack">
        <h1 className="page-title">Friends &amp; Study Groups</h1>
        <p className="muted">
          Sign in to connect with classmates and join study groups.
        </p>
        <div>
          <Link href="/signin?next=/friends" className="btn sc-btn-primary">
            Sign In
          </Link>
        </div>
      </div>
    );
  }

  if (user.role !== "student") {
    return (
      <div className="card stack">
        <h1 className="page-title">Friends &amp; Study Groups</h1>
        <p className="muted">
          Friends and Study Groups are for campus learners. Teachers can manage classes and
          reminders in Classes.
        </p>
      </div>
    );
  }

  async function handleSearch(e: FormEvent) {
    e.preventDefault();
    if (!query.trim()) return;
    const res = await searchStudents(query.trim());
    if (res.ok) setSearchResults(res.data.results);
    else setError(res.error.message);
  }

  async function openGroup(groupId: string) {
    setError(null);
    setActiveGroupId(groupId);
    const res = await fetchGroupMessages(groupId);
    if (res.ok) setMessages(res.data.messages);
    else setError(res.error.message);
  }

  async function handleSendMessage(e: FormEvent) {
    e.preventDefault();
    if (!activeGroupId || !msgText.trim()) return;
    const res = await sendGroupMessage(activeGroupId, {
      body: msgText.trim(),
      reminderAt: msgReminderAt ? new Date(msgReminderAt).toISOString() : undefined,
    });
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    setMsgText("");
    setMsgReminderAt("");
    await openGroup(activeGroupId);
  }

  return (
    <div className="stack">
      <section className="card stack sc-enter sc-hover-lift">
        <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
          <div>
            <h1 className="page-title" style={{ margin: 0 }}>
              Friends &amp; Study Groups
            </h1>
            <p className="muted" style={{ margin: "4px 0 0" }}>
              Your User ID: <strong>{data?.me.publicCode ?? "Generating..."}</strong>
            </p>
          </div>
          {data?.me.publicCode ? (
            <button
              type="button"
              className="btn"
              onClick={() => {
                void navigator.clipboard?.writeText(data.me.publicCode!);
                setNotice(`Copied your User ID: ${data.me.publicCode}`);
              }}
            >
              Copy My ID
            </button>
          ) : null}
        </div>
        {error ? <div className="alert alert--error">{error}</div> : null}
        {notice ? <div className="alert alert--ok">{notice}</div> : null}
      </section>

      <section className="card stack">
        <h2 className="card__title">Find Friends by User ID or Name</h2>
        <form className="row" style={{ gap: "10px" }} onSubmit={handleSearch}>
          <input
            className="input sc-input"
            placeholder="Enter User ID (e.g. SC-XXXXXX) or name..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button type="submit" className="btn btn--primary">
            Search
          </button>
        </form>
        {searchResults.length > 0 ? (
          <div className="stack">
            {searchResults.map((s) => (
              <div
                key={s.id}
                className="list-item row"
                style={{ justifyContent: "space-between", alignItems: "center" }}
              >
                <div>
                  <strong>{s.displayName ?? s.email}</strong>{" "}
                  <span className="muted">({s.publicCode ?? "No ID"})</span>
                </div>
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={async () => {
                    const res = await sendFriendRequest(s.id);
                    if (res.ok) {
                      setNotice(`Friend request sent to ${s.displayName ?? s.publicCode}!`);
                      await refresh();
                    } else setError(res.error.message);
                  }}
                >
                  Add Friend
                </button>
              </div>
            ))}
          </div>
        ) : null}
      </section>

      {(data?.incomingRequests.length ?? 0) > 0 ? (
        <section className="card stack">
          <h2 className="card__title">Incoming Friend Requests</h2>
          {data!.incomingRequests.map((req) => (
            <div
              key={req.id}
              className="list-item row"
              style={{ justifyContent: "space-between", alignItems: "center" }}
            >
              <div>
                <strong>{req.from.displayName ?? req.from.email}</strong>{" "}
                <span className="muted">({req.from.publicCode})</span>
              </div>
              <div className="row" style={{ gap: "8px" }}>
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={async () => {
                    setError(null);
                    const res = await decideFriendRequest(req.id, "accepted");
                    if (!res.ok) {
                      setError(res.error.message);
                      return;
                    }
                    setNotice("Friend request accepted!");
                    await refresh();
                  }}
                >
                  Accept
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={async () => {
                    setError(null);
                    const res = await decideFriendRequest(req.id, "rejected");
                    if (!res.ok) {
                      setError(res.error.message);
                      return;
                    }
                    await refresh();
                  }}
                >
                  Decline
                </button>
              </div>
            </div>
          ))}
        </section>
      ) : null}

      <div className="grid-2">
        <section className="card stack">
          <h2 className="card__title">My Friends ({data?.friends.length ?? 0})</h2>
          {(data?.friends ?? []).length === 0 ? (
            <p className="muted">No friends yet. Search by User ID above to connect.</p>
          ) : (
            data!.friends.map((f) => (
              <div key={f.id} className="list-item row" style={{ justifyContent: "space-between" }}>
                <span>
                  <strong>{f.displayName ?? f.email}</strong>
                </span>
                <span className="badge">{f.publicCode}</span>
              </div>
            ))
          )}
        </section>

        <section className="card stack">
          <h2 className="card__title">Personal Reminders</h2>
          <form
            className="stack"
            onSubmit={async (e) => {
              e.preventDefault();
              const res = await createPersonalReminder({
                title: remTitle.trim(),
                scheduledFor: remTime ? new Date(remTime).toISOString() : new Date().toISOString(),
              });
              if (res.ok) {
                setRemTitle("");
                setRemTime("");
                setNotice("Reminder saved!");
                await refresh();
              } else setError(res.error.message);
            }}
          >
            <input
              className="input sc-input"
              required
              placeholder="Reminder title (e.g. Revise Maths Module 1)"
              value={remTitle}
              onChange={(e) => setRemTitle(e.target.value)}
            />
            <div className="row" style={{ gap: "8px" }}>
              <input
                type="datetime-local"
                className="input sc-input"
                value={remTime}
                onChange={(e) => setRemTime(e.target.value)}
              />
              <button type="submit" className="btn btn--primary">
                Set Reminder
              </button>
            </div>
          </form>
          {(data?.reminders ?? []).map((r) => (
            <div key={r.id} className="list-item">
              <strong>{r.title}</strong>
              <div className="muted" style={{ fontSize: "12px" }}>
                {new Date(r.scheduledFor).toLocaleString()}
              </div>
            </div>
          ))}
        </section>
      </div>

      <section className="card stack">
        <h2 className="card__title">Study Groups</h2>
        <form
          className="stack"
          onSubmit={async (e) => {
            e.preventDefault();
            const res = await createStudentGroup({
              name: groupName.trim(),
              description: groupDesc.trim() || undefined,
              memberIds: selectedMemberIds,
            });
            if (res.ok) {
              setGroupName("");
              setGroupDesc("");
              setSelectedMemberIds([]);
              setNotice(`Created study group "${res.data.name}".`);
              await refresh();
            } else setError(res.error.message);
          }}
        >
          <div className="grid-2">
            <input
              className="input sc-input"
              required
              placeholder="Study group name (e.g. Sem 3 Exam Prep)"
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
            />
            <input
              className="input sc-input"
              placeholder="Description (optional)"
              value={groupDesc}
              onChange={(e) => setGroupDesc(e.target.value)}
            />
          </div>
          {(data?.friends ?? []).length > 0 ? (
            <div className="row" style={{ gap: "8px", flexWrap: "wrap" }}>
              {data!.friends.map((f) => {
                const checked = selectedMemberIds.includes(f.id);
                return (
                  <button
                    key={f.id}
                    type="button"
                    className={`btn ${checked ? "btn--primary" : ""}`}
                    onClick={() =>
                      setSelectedMemberIds((prev) =>
                        checked ? prev.filter((id) => id !== f.id) : [...prev, f.id],
                      )
                    }
                  >
                    {checked ? "✓ " : "+ "}
                    {f.displayName ?? f.publicCode}
                  </button>
                );
              })}
            </div>
          ) : null}
          <div>
            <button type="submit" className="btn btn--primary">
              Create Study Group
            </button>
          </div>
        </form>

        <div className="grid-2">
          <div className="stack">
            {(data?.groups ?? []).map((g) => (
              <div
                key={g.id}
                className="list-item row"
                style={{ justifyContent: "space-between", alignItems: "center" }}
              >
                <div>
                  <strong>{g.name}</strong>
                  <div className="muted" style={{ fontSize: "12px" }}>
                    {g.memberCount} members
                    {g.lastMessage ? ` · ${g.lastMessage.body.slice(0, 40)}` : ""}
                  </div>
                </div>
                <button type="button" className="btn" onClick={() => openGroup(g.id)}>
                  Open Chat
                </button>
              </div>
            ))}
          </div>

          {activeGroupId ? (
            <div className="list-item stack">
              <strong>Group Messages</strong>
              <div className="stack" style={{ maxHeight: "260px", overflowY: "auto" }}>
                {messages.map((m) => (
                  <div key={m.id} style={{ fontSize: "13px" }}>
                    <strong>{m.sender.displayName ?? m.sender.publicCode}:</strong> {m.body}
                    {m.reminderAt ? (
                      <span className="badge" style={{ marginLeft: "6px" }}>
                        Reminder: {new Date(m.reminderAt).toLocaleString()}
                      </span>
                    ) : null}
                  </div>
                ))}
              </div>
              <form className="stack" onSubmit={handleSendMessage}>
                <input
                  className="input sc-input"
                  required
                  placeholder="Write a message..."
                  value={msgText}
                  onChange={(e) => setMsgText(e.target.value)}
                />
                <div className="row" style={{ gap: "8px" }}>
                  <input
                    type="datetime-local"
                    className="input sc-input"
                    value={msgReminderAt}
                    onChange={(e) => setMsgReminderAt(e.target.value)}
                    title="Optional reminder time"
                  />
                  <button type="submit" className="btn btn--primary">
                    Send
                  </button>
                </div>
              </form>
            </div>
          ) : null}
        </div>
      </section>
    </div>
  );
}
