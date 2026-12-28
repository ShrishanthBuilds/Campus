import type { Metadata } from "next";
import Link from "next/link";
import { PublicLegalFooter } from "../../components/PublicLegalFooter";

export const metadata: Metadata = {
  title: "Privacy Policy — CampusArc",
  description:
    "How CampusArc collects, uses, protects, retains, and deletes Google OAuth, account, and academic workspace data.",
  alternates: {
    canonical: "https://campusarc.netlify.app/privacy",
  },
};

const LAST_UPDATED = "December 28, 2026";

export default function PrivacyPolicyPage() {
  return (
    <div
      className="stack"
      style={{
        maxWidth: "52rem",
        margin: "0 auto",
        padding: "0.75rem 0 6.5rem",
        gap: "1rem",
      }}
    >
      <article className="card stack" style={{ padding: "1.75rem", gap: "1.25rem" }}>
        <header
          className="stack"
          style={{
            gap: "0.65rem",
            paddingBottom: "1rem",
            borderBottom: "1px solid var(--border)",
          }}
        >
          <div
            className="row"
            style={{ justifyContent: "space-between", alignItems: "center", gap: "0.75rem" }}
          >
            <span className="badge badge--ok">CampusArc Legal</span>
            <span className="muted" style={{ fontSize: "0.82rem" }}>
              Last updated: {LAST_UPDATED}
            </span>
          </div>
          <h1 style={{ margin: 0, fontSize: "1.75rem", lineHeight: 1.2 }}>
            CampusArc Privacy Policy
          </h1>
          <p className="muted" style={{ margin: 0, fontSize: "0.95rem", lineHeight: 1.6 }}>
            This Privacy Policy explains how <strong>CampusArc</strong> (
            <a href="https://campusarc.netlify.app">campusarc.netlify.app</a>) collects, uses,
            stores, shares, and protects information when you use our web, Android, and desktop
            academic collaboration applications.
          </p>
        </header>

        <section className="stack" style={{ gap: "0.45rem" }} aria-labelledby="privacy-collect">
          <h2 id="privacy-collect" style={{ margin: 0, fontSize: "1.15rem" }}>
            1. Information We Collect
          </h2>
          <p style={{ margin: 0, lineHeight: 1.65 }}>
            We collect only the information needed to operate your account and academic workspace:
          </p>
          <ul style={{ margin: "0.25rem 0 0", paddingLeft: "1.25rem", lineHeight: 1.65 }}>
            <li>
              <strong>Google Sign-In (OAuth 2.0 / OIDC):</strong> When you choose to sign in with
              Google, CampusArc requests only the standard <code>openid</code>, <code>email</code>,
              and <code>profile</code> scopes using online access. We receive your Google account
              ID, verified email address, display name, and profile picture URL. We do not request
              access to your Gmail, Google Drive, Google Calendar, Contacts, or offline refresh
              tokens.
            </li>
            <li>
              <strong>Email &amp; Password Accounts:</strong> If you register directly, we collect
              your full name, email address, account role selection (student or teacher), and a
              password hashed with salted <code>scrypt</code> (we never store plaintext passwords).
            </li>
            <li>
              <strong>Academic Catalog &amp; Profile Details:</strong> Optional profile photo, bio,
              tag, GitHub/LinkedIn links, profile visibility setting, university, college, branch,
              semester, section, roll number, lab-batch preferences, and teaching subjects.
            </li>
            <li>
              <strong>Workspace &amp; Collaboration Data:</strong> Joined classes, class messages
              and group chats, schedules/timetables, study notes, uploaded documents, assignments
              and student submissions, events, reminders, friendships, bookmarks, and notifications.
            </li>
            <li>
              <strong>Optional WhatsApp Integration:</strong> If your institution enables WhatsApp
              verification or alerts, we process your verified phone number (E.164 format) and
              channel delivery logs.
            </li>
            <li>
              <strong>Security &amp; Session Metadata:</strong> Hashed session tokens, IP address,
              client user agent, rate-limit counters, and audit logs (such as sign-in failures and
              password reset requests).
            </li>
          </ul>
        </section>

        <section className="stack" style={{ gap: "0.45rem" }} aria-labelledby="privacy-use">
          <h2 id="privacy-use" style={{ margin: 0, fontSize: "1.15rem" }}>
            2. How We Use Information
          </h2>
          <ul style={{ margin: 0, paddingLeft: "1.25rem", lineHeight: 1.65 }}>
            <li>Authenticate you and maintain your signed-in session across supported clients.</li>
            <li>
              Enforce server-side role-based access control for students, class representatives
              (CRs), teachers, and administrators.
            </li>
            <li>
              Provide class hubs, weekly schedules, notes, assignment submissions, events, chat,
              reminders, and notifications.
            </li>
            <li>
              Validate uploaded files and run optional document/OCR extraction and AI-assisted
              academic features when requested.
            </li>
            <li>
              Protect the service against abuse through rate limiting, CSRF protection, and audit
              logging, and send transactional emails (such as password reset links) when SMTP is
              configured.
            </li>
          </ul>
          <p style={{ margin: "0.35rem 0 0", lineHeight: 1.65 }}>
            CampusArc does <strong>not</strong> sell your personal information and does{" "}
            <strong>not</strong> use your account data for advertising or data brokerage.
          </p>
        </section>

        <section
          className="stack"
          style={{
            gap: "0.5rem",
            padding: "1rem 1.1rem",
            borderRadius: "10px",
            border: "1px solid var(--border)",
            background: "var(--surface-muted)",
          }}
          aria-labelledby="privacy-google-limited-use"
        >
          <h2 id="privacy-google-limited-use" style={{ margin: 0, fontSize: "1.12rem" }}>
            3. Google API Services User Data Policy (Limited Use Disclosure)
          </h2>
          <p style={{ margin: 0, lineHeight: 1.65 }}>
            CampusArc&apos;s use and transfer to any other app of information received from Google
            APIs will adhere to the{" "}
            <a
              href="https://developers.google.com/terms/api-services-user-data-policy"
              target="_blank"
              rel="noopener noreferrer"
            >
              Google API Services User Data Policy
            </a>
            , including the Limited Use requirements.
          </p>
          <p style={{ margin: 0, lineHeight: 1.65 }}>
            Google account information (<code>openid</code>, <code>email</code>, and{" "}
            <code>profile</code>) is used strictly to authenticate you, create or match your
            CampusArc account, and display your name, email, and profile picture inside CampusArc.
            We do not use Google user data to serve ads, transfer it to data brokers, or train
            general-purpose AI models.
          </p>
        </section>

        <section className="stack" style={{ gap: "0.45rem" }} aria-labelledby="privacy-ai">
          <h2 id="privacy-ai" style={{ margin: 0, fontSize: "1.15rem" }}>
            4. Optional AI, Live Voice &amp; OCR Processing
          </h2>
          <p style={{ margin: 0, lineHeight: 1.65 }}>
            CampusArc offers optional AI-assisted features such as timetable photo/document OCR
            parsing, note classification and subject detection, assignment drafting, and an
            in-app assistant (including optional voice-to-text dictation and Live voice mode).
            Document extraction runs through CampusArc&apos;s dedicated AI processing service, and
            completions may be routed to administrator-configured AI providers (such as Google
            Gemini, Groq, Anthropic, or OpenAI-compatible endpoints).
          </p>
          <ul style={{ margin: "0.25rem 0 0", paddingLeft: "1.25rem", lineHeight: 1.65 }}>
            <li>
              <strong>Strict account-scoped isolation:</strong> The in-app AI only reads data that
              belongs to your signed-in account&apos;s authorized scope (your enrolled or managed
              classes, class schedules, visible events, active assignments, and accepted note
              titles). It is <strong>strictly forbidden</strong> from accessing other users&apos;
              private data, private direct messages, passwords, session tokens, API keys, or
              unjoined classes.
            </li>
            <li>
              <strong>Role-restricted actions:</strong> Server-side permissions are enforced before
              every AI action. Students have read-only study assistance and cannot create classes,
              events, or assignments via AI; CRs can act only within their assigned class; only
              verified teachers can create new classes via AI.
            </li>
            <li>
              <strong>No cross-user leakage or training:</strong> Your AI conversation context is
              used solely to answer your request within your own account. CampusArc does not share
              one user&apos;s private prompt or workspace data with another user&apos;s AI session.
            </li>
            <li>
              <strong>Voice-to-text &amp; Live audio:</strong> When you use the microphone button
              or floating Live voice pod, speech recognition and voice playback run through your
              browser&apos;s built-in Web Speech APIs. CampusArc does not record or store raw
              microphone audio on its servers.
            </li>
          </ul>
          <p style={{ margin: "0.35rem 0 0", lineHeight: 1.65 }}>
            Only the text, prompt, or uploaded document content required for the feature you invoke
            is processed. Please avoid submitting sensitive personal records (such as government
            IDs or financial details) into chat or uploaded files.
          </p>
        </section>

        <section className="stack" style={{ gap: "0.45rem" }} aria-labelledby="privacy-cookies">
          <h2 id="privacy-cookies" style={{ margin: 0, fontSize: "1.15rem" }}>
            5. Cookies &amp; Browser Storage
          </h2>
          <ul style={{ margin: 0, paddingLeft: "1.25rem", lineHeight: 1.65 }}>
            <li>
              <strong>Session cookie (<code>smartcampus_session</code>):</strong> Strictly
              necessary <code>HttpOnly</code>, <code>SameSite=Lax</code> cookie (marked{" "}
              <code>Secure</code> in production) that keeps you signed in (default expiry: 7 days /
              168 hours, configurable per deployment).
            </li>
            <li>
              <strong>OAuth state cookies (<code>smartcampus_oauth_state</code>):</strong>{" "}
              Short-lived <code>HttpOnly</code> CSRF protection cookies set only while signing in
              with Google (default expiry: 10 minutes) and cleared when authentication finishes.
            </li>
            <li>
              <strong>Local &amp; session storage:</strong> Non-tracking client preferences such as
              dark/light theme (<code>sc_theme</code>), performance tier (<code>sc_perf</code>), and
              transient navigation/preview state. We do not use third-party advertising cookies.
            </li>
          </ul>
        </section>

        <section className="stack" style={{ gap: "0.45rem" }} aria-labelledby="privacy-security">
          <h2 id="privacy-security" style={{ margin: 0, fontSize: "1.15rem" }}>
            6. Data Storage &amp; Security
          </h2>
          <p style={{ margin: 0, lineHeight: 1.65 }}>
            Structured account and academic data is stored in <strong>PostgreSQL</strong> via
            parameterized queries. Uploaded study files pass through temporary quarantine and
            technical validation (including magic-byte checks) before being saved to local or
            S3-compatible object storage. Passwords are stored as salted <code>scrypt</code> hashes,
            session tokens are stored hashed, password reset tokens expire after 15 minutes, and
            state-changing cookie-authenticated requests enforce CSRF checks. While we apply
            layered security safeguards, no online service can guarantee absolute security.
          </p>
        </section>

        <section className="stack" style={{ gap: "0.45rem" }} aria-labelledby="privacy-sharing">
          <h2 id="privacy-sharing" style={{ margin: 0, fontSize: "1.15rem" }}>
            7. Data Sharing
          </h2>
          <p style={{ margin: 0, lineHeight: 1.65 }}>
            We share data only as necessary to deliver CampusArc:
          </p>
          <ul style={{ margin: 0, paddingLeft: "1.25rem", lineHeight: 1.65 }}>
            <li>
              Within your enrolled classes and institution according to your role permissions and
              profile visibility settings.
            </li>
            <li>
              With service operators providing hosting, PostgreSQL storage, S3-compatible file
              storage, SMTP email delivery, or administrator-configured AI/OCR APIs.
            </li>
            <li>With Google strictly to complete Google OAuth sign-in when you choose it.</li>
            <li>When required by applicable law or to protect users and platform security.</li>
          </ul>
        </section>

        <section className="stack" style={{ gap: "0.45rem" }} aria-labelledby="privacy-retention">
          <h2 id="privacy-retention" style={{ margin: 0, fontSize: "1.15rem" }}>
            8. Data Retention &amp; Deletion Instructions
          </h2>
          <ul style={{ margin: 0, paddingLeft: "1.25rem", lineHeight: 1.65 }}>
            <li>
              <strong>Active Sessions:</strong> Signing out revokes your current session token
              immediately; expired sessions are no longer valid after their TTL (default 7 days).
            </li>
            <li>
              <strong>Profile Controls:</strong> You can edit your profile information or toggle
              profile visibility directly from your{" "}
              <Link href="/profile">Profile</Link> page.
            </li>
            <li>
              <strong>Account &amp; Data Deletion:</strong> To request deletion of your CampusArc
              account or personal data, contact your institution&apos;s CampusArc administrator or
              CampusArc Support (see Contact below). Limited security/audit records may be retained
              where required by institutional policy or law.
            </li>
            <li>
              <strong>Revoke Google Access:</strong> You can disconnect CampusArc from your Google
              account at any time via{" "}
              <a
                href="https://myaccount.google.com/permissions"
                target="_blank"
                rel="noopener noreferrer"
              >
                Google Account Permissions
              </a>
              .
            </li>
          </ul>
        </section>

        <section className="stack" style={{ gap: "0.45rem" }} aria-labelledby="privacy-children">
          <h2 id="privacy-children" style={{ margin: 0, fontSize: "1.15rem" }}>
            9. Children &amp; Student Notice
          </h2>
          <p style={{ margin: 0, lineHeight: 1.65 }}>
            CampusArc is built for college, university, and higher-education academic communities
            and is not intended for children under 13 (or the minimum digital consent age in your
            jurisdiction). If you believe personal data from a child has been collected without
            appropriate institutional or guardian authorization, please contact your institution
            administrator or CampusArc Support for prompt removal.
          </p>
        </section>

        <section className="stack" style={{ gap: "0.45rem" }} aria-labelledby="privacy-changes">
          <h2 id="privacy-changes" style={{ margin: 0, fontSize: "1.15rem" }}>
            10. Changes to This Policy
          </h2>
          <p style={{ margin: 0, lineHeight: 1.65 }}>
            We may update this Privacy Policy as CampusArc features evolve. Material changes will
            be reflected by updating the &ldquo;Last updated&rdquo; date at the top of this page.
          </p>
        </section>

        <section className="stack" style={{ gap: "0.45rem" }} aria-labelledby="privacy-contact">
          <h2 id="privacy-contact" style={{ margin: 0, fontSize: "1.15rem" }}>
            11. Contact
          </h2>
          <p style={{ margin: 0, lineHeight: 1.65 }}>
            For privacy questions, data access, or deletion requests, please contact{" "}
            <strong>CampusArc Support</strong> at{" "}
            <a href="mailto:Shrishanthsandigawad1@gmail.com">Shrishanthsandigawad1@gmail.com</a>{" "}
            or through your institution&apos;s CampusArc administrator.
          </p>
          <div className="row" style={{ gap: "0.75rem", marginTop: "0.25rem", flexWrap: "wrap" }}>
            <Link href="/" className="btn btn--secondary">
              Back to Home
            </Link>
            <Link href="/terms" className="btn btn--secondary">
              Read Terms of Service
            </Link>
            <Link href="/signin" className="btn sc-btn-primary">
              Sign In
            </Link>
          </div>
        </section>

        <PublicLegalFooter currentPath="/privacy" />
      </article>
    </div>
  );
}
