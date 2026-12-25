import type { Metadata } from "next";
import Link from "next/link";
import { PublicLegalFooter } from "../../components/PublicLegalFooter";

export const metadata: Metadata = {
  title: "Terms of Service — CampusArc",
  description:
    "Terms of Service governing access to and use of CampusArc academic collaboration workspaces.",
  alternates: {
    canonical: "https://campusarc.netlify.app/terms",
  },
};

const LAST_UPDATED = "December 25, 2026";

export default function TermsOfServicePage() {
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
            CampusArc Terms of Service
          </h1>
          <p className="muted" style={{ margin: 0, fontSize: "0.95rem", lineHeight: 1.6 }}>
            These Terms of Service govern your access to and use of <strong>CampusArc</strong> (
            <a href="https://campusarc.netlify.app">campusarc.netlify.app</a>), including our web,
            Android, and desktop applications.
          </p>
        </header>

        <section className="stack" style={{ gap: "0.45rem" }} aria-labelledby="terms-acceptance">
          <h2 id="terms-acceptance" style={{ margin: 0, fontSize: "1.15rem" }}>
            1. Acceptance of Terms
          </h2>
          <p style={{ margin: 0, lineHeight: 1.65 }}>
            By accessing or using CampusArc, you agree to these Terms of Service and our{" "}
            <Link href="/privacy">Privacy Policy</Link>. If you do not agree, do not use the
            service. When using CampusArc through an educational institution, your institution&apos;s
            academic and conduct policies also apply.
          </p>
        </section>

        <section className="stack" style={{ gap: "0.45rem" }} aria-labelledby="terms-purpose">
          <h2 id="terms-purpose" style={{ margin: 0, fontSize: "1.15rem" }}>
            2. Purpose of the Service
          </h2>
          <p style={{ margin: 0, lineHeight: 1.65 }}>
            CampusArc is an academic collaboration workspace that helps students, class
            representatives (CRs), teachers, and administrators organize classes, schedules, study
            notes, assignments, events, reminders, and class discussions in one place.
          </p>
        </section>

        <section className="stack" style={{ gap: "0.45rem" }} aria-labelledby="terms-accounts">
          <h2 id="terms-accounts" style={{ margin: 0, fontSize: "1.15rem" }}>
            3. Accounts &amp; Role Responsibilities
          </h2>
          <p style={{ margin: 0, lineHeight: 1.65 }}>
            You may sign in with Google or register with email and password. You are responsible
            for providing accurate account information, safeguarding your credentials, and all
            activity under your account. Permissions are enforced server-side based on your role:
          </p>
          <ul style={{ margin: "0.25rem 0 0", paddingLeft: "1.25rem", lineHeight: 1.65 }}>
            <li>
              <strong>Students:</strong> Access enrolled class resources, keep personal schedules
              and academic details accurate, submit original coursework, and respect classmates and
              faculty.
            </li>
            <li>
              <strong>Class Representatives (CRs):</strong> Use elevated class permissions only for
              authorized updates such as sharing notes, schedules, events, and class reminders.
            </li>
            <li>
              <strong>Teachers:</strong> Manage assigned classes, learning materials, schedules,
              and assignments responsibly. Teacher verification status may be reviewed by
              administrators.
            </li>
            <li>
              <strong>Administrators:</strong> Maintain academic catalogs, review role approvals,
              configure platform integrations (such as AI providers), and enforce institutional
              policies.
            </li>
          </ul>
        </section>

        <section className="stack" style={{ gap: "0.45rem" }} aria-labelledby="terms-content">
          <h2 id="terms-content" style={{ margin: 0, fontSize: "1.15rem" }}>
            4. User-Uploaded Content &amp; Acceptable Use
          </h2>
          <p style={{ margin: 0, lineHeight: 1.65 }}>
            You retain ownership of the notes, assignments, messages, and files you upload to
            CampusArc. By uploading content, you grant CampusArc a limited, non-exclusive license
            to host, validate, process (including optional AI/OCR parsing you trigger), and display
            it to authorized members of your workspace solely to operate the service.
          </p>
          <p style={{ margin: "0.25rem 0 0", lineHeight: 1.65 }}>You agree not to:</p>
          <ul style={{ margin: 0, paddingLeft: "1.25rem", lineHeight: 1.65 }}>
            <li>Upload unlawful, infringing, defamatory, harassing, or abusive material.</li>
            <li>
              Upload malware, spoofed file formats, or attempt to bypass upload quarantine, rate
              limits, or role-based access controls.
            </li>
            <li>
              Impersonate another student, teacher, CR, or administrator, or misuse class invite
              codes.
            </li>
            <li>
              Use CampusArc to facilitate academic dishonesty, spam, or unauthorized scraping of
              user data.
            </li>
          </ul>
        </section>

        <section className="stack" style={{ gap: "0.45rem" }} aria-labelledby="terms-ai">
          <h2 id="terms-ai" style={{ margin: 0, fontSize: "1.15rem" }}>
            5. AI-Assisted Features Disclaimer
          </h2>
          <p style={{ margin: 0, lineHeight: 1.65 }}>
            CampusArc includes optional AI-assisted tools for study guidance, timetable extraction
            (OCR), note classification, and assignment drafting. AI-generated outputs may be
            incomplete or inaccurate and do not constitute official academic, grading, or
            institutional advice. You are responsible for reviewing and verifying any AI-generated
            schedules, summaries, events, or drafts before relying on them.
          </p>
        </section>

        <section className="stack" style={{ gap: "0.45rem" }} aria-labelledby="terms-availability">
          <h2 id="terms-availability" style={{ margin: 0, fontSize: "1.15rem" }}>
            6. Availability &amp; Changes to the Service
          </h2>
          <p style={{ margin: 0, lineHeight: 1.65 }}>
            We aim to keep CampusArc reliable, but we do not guarantee uninterrupted or error-free
            availability. Features may be modified, suspended, or discontinued over time for
            maintenance, security, or operational reasons. Please keep independent backups of
            important academic files and submissions.
          </p>
        </section>

        <section className="stack" style={{ gap: "0.45rem" }} aria-labelledby="terms-termination">
          <h2 id="terms-termination" style={{ margin: 0, fontSize: "1.15rem" }}>
            7. Suspension &amp; Termination
          </h2>
          <p style={{ margin: 0, lineHeight: 1.65 }}>
            You may stop using CampusArc at any time and request account deletion as described in
            the <Link href="/privacy">Privacy Policy</Link>. We or your institution&apos;s
            administrators may suspend or terminate access to accounts that violate these Terms,
            compromise platform security, or breach institutional rules.
          </p>
        </section>

        <section className="stack" style={{ gap: "0.45rem" }} aria-labelledby="terms-liability">
          <h2 id="terms-liability" style={{ margin: 0, fontSize: "1.15rem" }}>
            8. Disclaimers &amp; Limitation of Liability
          </h2>
          <p style={{ margin: 0, lineHeight: 1.65 }}>
            To the fullest extent permitted by applicable law, CampusArc is provided &ldquo;as
            is&rdquo; and &ldquo;as available&rdquo; without warranties of any kind, express or
            implied, including fitness for a particular purpose or non-infringement. To the extent
            permitted by law, CampusArc and its operators are not liable for indirect, incidental,
            special, consequential, or punitive damages, or for loss of data, grades, or academic
            opportunities arising from your use of the service.
          </p>
        </section>

        <section className="stack" style={{ gap: "0.45rem" }} aria-labelledby="terms-updates">
          <h2 id="terms-updates" style={{ margin: 0, fontSize: "1.15rem" }}>
            9. Changes &amp; Contact
          </h2>
          <p style={{ margin: 0, lineHeight: 1.65 }}>
            We may revise these Terms periodically by posting an updated version with a new
            &ldquo;Last updated&rdquo; date. Continued use of CampusArc after changes take effect
            constitutes acceptance of the revised Terms. Questions may be directed to{" "}
            <strong>CampusArc Support</strong> at{" "}
            <a href="mailto:Shrishanthsandigawad1@gmail.com">Shrishanthsandigawad1@gmail.com</a>{" "}
            or via your institution&apos;s CampusArc administrator.
          </p>
          <div className="row" style={{ gap: "0.75rem", marginTop: "0.25rem", flexWrap: "wrap" }}>
            <Link href="/" className="btn btn--secondary">
              Back to Home
            </Link>
            <Link href="/privacy" className="btn btn--secondary">
              Read Privacy Policy
            </Link>
            <Link href="/signin" className="btn sc-btn-primary">
              Sign In
            </Link>
          </div>
        </section>

        <PublicLegalFooter currentPath="/terms" />
      </article>
    </div>
  );
}
