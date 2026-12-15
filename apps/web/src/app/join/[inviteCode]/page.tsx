"use client";

import { Suspense, useEffect, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import type { AuthenticatedUser } from "@smartcampus/contracts";
import { fetchCurrentUser, fetchInviteDetails, joinByInviteCode } from "../../../lib/api";
import { LoadingScreen } from "../../../components/LoadingScreen";
import { SignInButton } from "../../../components/SignInButton";

function JoinClassInviteContent() {
  const params = useParams<{ inviteCode: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();
  const inviteCode = params?.inviteCode ?? "";
  const refParam = searchParams.get("ref");

  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [details, setDetails] = useState<{
    classId: string;
    className: string;
    associationName: string;
    collegeName: string;
    branchName: string | null;
    semesterLabel: string | null;
    teacherName: string | null;
    crId?: string | null;
    invitedBy?: { id: string; name: string; role: "cr" | "teacher" | "hod" } | null;
    memberCount: number;
    inviteCode: string;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [joinedMessage, setJoinedMessage] = useState<string | null>(null);

  useEffect(() => {
    async function init() {
      const [meRes, invRes] = await Promise.all([
        fetchCurrentUser(),
        fetchInviteDetails(inviteCode, refParam),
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
    const res = await joinByInviteCode(inviteCode, refParam);
    setJoining(false);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    setJoinedMessage(`You have joined ${details?.className ?? "this class"}!`);
  }

  const nextUrl = refParam
    ? `/join/${encodeURIComponent(inviteCode)}?ref=${encodeURIComponent(refParam)}`
    : `/join/${encodeURIComponent(inviteCode)}`;

  return (
    <div className="card stack" style={{ maxWidth: "520px", margin: "24px auto" }}>
      <h1 className="page-title" style={{ margin: 0 }}>
        Class Invite
      </h1>
      {error ? <div className="alert alert--error">{error}</div> : null}
      {joinedMessage ? <div className="alert alert--ok">{joinedMessage}</div> : null}

      {details ? (
        <div className="stack" style={{ gap: "10px" }}>
          <div className="list-item stack" style={{ gap: "6px" }}>
            <strong style={{ fontSize: "18px" }}>{details.className}</strong>
            <div className="muted">
              {details.associationName} · {details.collegeName}
            </div>
            <div className="muted" style={{ fontSize: "13px" }}>
              Branch: {details.branchName ?? "General"} · Semester: {details.semesterLabel ?? "All"}
            </div>
            <div className="muted" style={{ fontSize: "13px" }}>
              Class Teacher: {details.teacherName ?? "Assigned Faculty"} · {details.memberCount}{" "}
              students
            </div>
            {details.invitedBy ? (
              <div style={{ fontSize: "13px" }}>
                <span className="badge badge--ok">
                  Invited via {details.invitedBy.role.toUpperCase()} {details.invitedBy.name} Link
                </span>
              </div>
            ) : null}
          </div>

          <div className="row" style={{ gap: "10px", flexWrap: "wrap" }}>
            {user ? (
              <button
                type="button"
                className="btn btn--primary"
                disabled={joining || Boolean(joinedMessage)}
                onClick={handleJoin}
              >
                {joining ? "Joining..." : joinedMessage ? "Joined" : "Join"}
              </button>
            ) : (
              <SignInButton next={nextUrl} label="Sign In to Join" />
            )}
            <a className="btn" href={`smartcampus://join/${encodeURIComponent(inviteCode)}`}>
              Open in SmartCampus App
            </a>
            {joinedMessage ? (
              <button type="button" className="btn" onClick={() => router.push("/associations")}>
                Go to Associations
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
