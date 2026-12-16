"use client";

import { Suspense, useEffect, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import type { AuthenticatedUser } from "@smartcampus/contracts";
import {
  fetchClassInvite,
  fetchCurrentUser,
  joinClassByInvite,
  type ClassInvitePreviewDto,
} from "../../../lib/api";
import { LoadingScreen } from "../../../components/LoadingScreen";
import { SignInButton } from "../../../components/SignInButton";

function JoinClassInviteContent() {
  const params = useParams<{ inviteCode: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();
  const inviteCode = params?.inviteCode ?? "";
  const refParam = searchParams.get("ref");

  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [details, setDetails] = useState<ClassInvitePreviewDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [joinedMessage, setJoinedMessage] = useState<string | null>(null);

  useEffect(() => {
    async function init() {
      const [meRes, invRes] = await Promise.all([
        fetchCurrentUser(),
        fetchClassInvite(inviteCode, refParam),
      ]);
      if (meRes.ok) setUser(meRes.data.user);
      if (invRes.ok) setDetails(invRes.data);
      else setError(invRes.error.message);
      setLoading(false);
    }
    if (inviteCode) {
      void init();
    } else {
      setError("Invalid invite code.");
      setLoading(false);
    }
  }, [inviteCode, refParam]);

  if (loading) return <LoadingScreen message="Loading class invite..." />;

  async function handleJoin() {
    setError(null);
    setJoining(true);
    const res = await joinClassByInvite(inviteCode, refParam);
    setJoining(false);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    setJoinedMessage(
      res.data.joinedAs === "teacher"
        ? `You joined ${res.data.className} as a Co-Teacher!`
        : `You have joined ${res.data.className}!`,
    );
  }

  const nextUrl = refParam
    ? `/join/${encodeURIComponent(inviteCode)}?ref=${encodeURIComponent(refParam)}`
    : `/join/${encodeURIComponent(inviteCode)}`;

  return (
    <div className="card stack" style={{ maxWidth: "520px", margin: "24px auto" }}>
      <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
        <h1 className="page-title" style={{ margin: 0 }}>
          Class Invite
        </h1>
        {details ? (
          <span className="badge badge--ok">
            {details.inviteKind === "teacher" ? "Teacher Invite" : "Student Invite"}
          </span>
        ) : null}
      </div>
      {error ? <div className="sc-alert sc-alert--error">{error}</div> : null}
      {joinedMessage ? <div className="sc-alert sc-alert--success">{joinedMessage}</div> : null}

      {details ? (
        <div className="stack" style={{ gap: "10px" }}>
          <div className="list-item row" style={{ gap: "12px", alignItems: "center" }}>
            {details.logoUrl ? (
              <img
                src={details.logoUrl}
                alt={details.name}
                width={52}
                height={52}
                style={{
                  borderRadius: "14px",
                  objectFit: "cover",
                  border: "1px solid var(--border)",
                }}
              />
            ) : (
              <div
                style={{
                  width: 52,
                  height: 52,
                  borderRadius: "14px",
                  background: "linear-gradient(135deg, #0ea5e9, #6366f1)",
                  color: "#fff",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontWeight: 700,
                  fontSize: "1.2rem",
                  flexShrink: 0,
                }}
              >
                {details.name.slice(0, 2).toUpperCase()}
              </div>
            )}
            <div className="stack" style={{ gap: "3px" }}>
              <strong style={{ fontSize: "18px" }}>{details.name}</strong>
              <div className="muted" style={{ fontSize: "13px" }}>
                {details.collegeName}
                {details.branchName ? ` · ${details.branchName}` : ""}
              </div>
              {details.description ? (
                <div className="muted" style={{ fontSize: "13px" }}>
                  {details.description}
                </div>
              ) : null}
              <div className="muted" style={{ fontSize: "12px" }}>
                Class Teacher: {details.classTeacherName ?? "Faculty"} · {details.memberCount}{" "}
                members
              </div>
            </div>
          </div>

          {details.invitedBy ? (
            <div style={{ fontSize: "13px" }}>
              <span className="badge badge--ok">
                Invited via {details.invitedBy.role.toUpperCase()} {details.invitedBy.name} Link
              </span>
            </div>
          ) : null}

          <div className="row" style={{ gap: "10px", flexWrap: "wrap" }}>
            {user ? (
              <button
                type="button"
                className="btn sc-btn-primary"
                disabled={joining || Boolean(joinedMessage)}
                onClick={handleJoin}
              >
                {joining
                  ? "Joining..."
                  : joinedMessage
                    ? "Joined"
                    : details.inviteKind === "teacher"
                      ? "Join as Teacher"
                      : "Join Class"}
              </button>
            ) : (
              <SignInButton next={nextUrl} label="Sign In to Join" />
            )}
            {joinedMessage ? (
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => router.push(`/classes?classId=${encodeURIComponent(details.id)}`)}
              >
                Open Class Workspace
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function JoinClassInvitePage() {
  return (
    <Suspense fallback={<LoadingScreen message="Loading class invite..." />}>
      <JoinClassInviteContent />
    </Suspense>
  );
}
