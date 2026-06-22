export default function PrivacyPolicy() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="max-w-3xl mx-auto px-6 py-12">
        <h1 className="text-3xl font-bold mb-2">Privacy Policy</h1>
        <p className="text-sm text-muted-foreground mb-10">Effective date: June 22, 2026</p>

        <section className="mb-8">
          <h2 className="text-xl font-semibold mb-3">Overview</h2>
          <p className="text-sm text-muted-foreground leading-relaxed">
            Magic Travel Expense Manager ("the App") is a business expense-tracking application for
            employees and finance teams. This Privacy Policy explains what information we collect,
            how we use it, and your rights regarding your data. By using the App, you agree to the
            practices described here.
          </p>
        </section>

        <section className="mb-8">
          <h2 className="text-xl font-semibold mb-3">Information We Collect</h2>
          <ul className="space-y-3 text-sm text-muted-foreground leading-relaxed list-disc list-inside">
            <li>
              <strong className="text-foreground">Account information</strong> — name, email address,
              department, and employee level, provided when you register or onboard.
            </li>
            <li>
              <strong className="text-foreground">Trip and expense data</strong> — trip details,
              expense categories, amounts, currencies, dates, descriptions, and per-diem calculations
              that you or your colleagues enter into the App.
            </li>
            <li>
              <strong className="text-foreground">Receipt attachments</strong> — image files you
              upload as proof of expense.
            </li>
            <li>
              <strong className="text-foreground">Usage information</strong> — basic server logs
              (IP address, request timestamps) generated when you interact with the App.
            </li>
          </ul>
        </section>

        <section className="mb-8">
          <h2 className="text-xl font-semibold mb-3">How We Use Your Information</h2>
          <ul className="space-y-3 text-sm text-muted-foreground leading-relaxed list-disc list-inside">
            <li>To provide and operate the expense-tracking features of the App.</li>
            <li>To authenticate your identity and manage your account.</li>
            <li>To generate expense reports and summaries for your organization.</li>
            <li>To ensure security and prevent unauthorized access.</li>
          </ul>
          <p className="text-sm text-muted-foreground leading-relaxed mt-3">
            We do <strong className="text-foreground">not</strong> sell, rent, or share your personal
            data with third parties for marketing or advertising purposes.
          </p>
        </section>

        <section className="mb-8">
          <h2 className="text-xl font-semibold mb-3">Third-Party Services</h2>
          <p className="text-sm text-muted-foreground leading-relaxed mb-3">
            The App relies on the following third-party services to function:
          </p>
          <ul className="space-y-3 text-sm text-muted-foreground leading-relaxed list-disc list-inside">
            <li>
              <strong className="text-foreground">Clerk (clerk.com)</strong> — handles user
              authentication and session management. Clerk processes your email address and
              authentication credentials. See{" "}
              <a
                href="https://clerk.com/privacy"
                target="_blank"
                rel="noopener noreferrer"
                className="underline hover:text-foreground"
              >
                Clerk's Privacy Policy
              </a>{" "}
              for details.
            </li>
            <li>
              <strong className="text-foreground">Object storage (Replit App Storage)</strong> —
              receipt images you upload are stored in a private object-storage bucket. Files are
              accessible only to authorized users within your organization.
            </li>
          </ul>
        </section>

        <section className="mb-8">
          <h2 className="text-xl font-semibold mb-3">Data Retention</h2>
          <p className="text-sm text-muted-foreground leading-relaxed">
            Your data is retained for as long as your account is active or as needed to provide the
            service to your organization. If your account is removed by an administrator, your
            personal profile data will be deleted or anonymized. Expense and trip records may be
            retained for accounting and audit purposes as required by your organization's policies.
          </p>
        </section>

        <section className="mb-8">
          <h2 className="text-xl font-semibold mb-3">Data Security</h2>
          <p className="text-sm text-muted-foreground leading-relaxed">
            We use industry-standard measures to protect your data, including encrypted connections
            (HTTPS/TLS), authentication tokens, and access controls. Receipt files are stored in
            private buckets and are not publicly accessible without a time-limited signed URL.
          </p>
        </section>

        <section className="mb-8">
          <h2 className="text-xl font-semibold mb-3">Your Rights</h2>
          <p className="text-sm text-muted-foreground leading-relaxed">
            You may request access to, correction of, or deletion of your personal data by contacting
            your organization's administrator or reaching out to us directly at the address below.
            Certain data may be retained to comply with legal or audit obligations.
          </p>
        </section>

        <section className="mb-8">
          <h2 className="text-xl font-semibold mb-3">Children's Privacy</h2>
          <p className="text-sm text-muted-foreground leading-relaxed">
            The App is intended for use by employees and is not directed to children under the age
            of 13. We do not knowingly collect personal data from children.
          </p>
        </section>

        <section className="mb-8">
          <h2 className="text-xl font-semibold mb-3">Changes to This Policy</h2>
          <p className="text-sm text-muted-foreground leading-relaxed">
            We may update this Privacy Policy from time to time. When we do, we will revise the
            effective date at the top of this page. Continued use of the App after changes are
            posted constitutes your acceptance of the updated policy.
          </p>
        </section>

        <section className="mb-8">
          <h2 className="text-xl font-semibold mb-3">Contact Us</h2>
          <p className="text-sm text-muted-foreground leading-relaxed">
            If you have questions or concerns about this Privacy Policy or how your data is handled,
            please contact your organization's system administrator or email us at{" "}
            <a
              href="mailto:support@magicexpense.app"
              className="underline hover:text-foreground"
            >
              support@magicexpense.app
            </a>
            .
          </p>
        </section>

        <div className="border-t border-border pt-6 text-xs text-muted-foreground">
          © {new Date().getFullYear()} Magic Travel Expense Manager. All rights reserved.
        </div>
      </div>
    </div>
  );
}
