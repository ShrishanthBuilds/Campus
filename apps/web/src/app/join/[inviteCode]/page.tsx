"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import type { AuthenticatedUser } from "@smartcampus/contracts";
import { fetchCurrentUser, fetchInviteDetails, joinByInviteCode } from "../../../lib/api";
import { LoadingScreen } from "../../../components/LoadingScreen";
import { SignInButton } from "../../../components/SignInButton";

export default function JoinClassInvitePage() {
  const params = useParams<{ inviteCode: string }>();
  const router = useRouter();
  const inviteCode = params?.inviteCode ?? "";

  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [details, setDetails] = useState<{
    classId: string;
    className: string;
    associationName: string;
    collegeName: string;
    branchName: string | null;
    semesterLabel: string | null;
    teacherName: string | null;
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
        fetchInviteDetails(inviteCode),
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
  }, [inviteCode]);

  if (loading) return <LoadingScreen message="Loading class invite..." />;

  async function handleJoin() {
    setError(null);
    setJoining(true);
    const res = await joinByInviteCode(inviteCode);
    setJoining(false);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    setJoinedMessage(`You have joined ${details?.className ?? "this class"}!`);
  }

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
              <SignInButton
                next={`/join/${encodeURIComponent(inviteCode)}`}
                label="Sign In to Join"
              />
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
