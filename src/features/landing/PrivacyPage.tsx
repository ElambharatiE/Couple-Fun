import { Link } from 'react-router-dom'
import { LegalLayout } from './LegalLayout'

export default function PrivacyPage() {
  return (
    <LegalLayout title="Privacy Policy" updated="[date to be set before launch]">
      <section>
        <h2>The short version</h2>
        <p>
          True Lover is a private app for two people. What you and your partner share is visible only to the two of you. We don&apos;t run ads, we don&apos;t sell your data,
          and there is no public profile or feed.
        </p>
      </section>

      <section>
        <h2>Who we are and how to reach us</h2>
        <p>[Company / operator name and postal address to be added.] Questions or requests: [contact email to be added].</p>
      </section>

      <section>
        <h2>Data we store</h2>
        <ul>
          <li><strong>Account:</strong> your email address and a securely hashed password, managed by our authentication provider (Supabase).</li>
          <li><strong>Profile:</strong> display name, username, avatar, theme, and your privacy and notification preferences.</li>
          <li><strong>Private details (optional):</strong> date of birth, gender, phone number and a short relationship note. These are stored separately from your profile and are visible only to you.</li>
          <li><strong>Couple space:</strong> couple name, relationship start date, anniversary, time zone, couple photo, Love Points, streaks, level and achievements.</li>
          <li><strong>Shared content:</strong> messages, photos, voice notes and other media, memories, journal entries you choose to share, calendar events, wishlist items, scrapbook pages, drawings, game results and challenge responses.</li>
          <li><strong>Notifications, blocks and reports:</strong> in-app notifications addressed to you, people you have blocked, and any report you file.</li>
        </ul>
      </section>

      <section>
        <h2>Who can see it</h2>
        <ul>
          <li>Your profile is visible only to you and your connected partner, and your private details only to you.</li>
          <li>Shared content is visible only to the two members of your couple. This is enforced by row-level security rules in the database, not only in the app.</li>
          <li>Private journal entries and wishlist items you keep private are visible only to you.</li>
          <li>If surprise-gift protection is on, you can&apos;t see when your partner has claimed an item on your wishlist.</li>
          <li>Reports you file are visible to you and to the operators who review them.</li>
        </ul>
        <p>Service operators with database or dashboard access can technically access stored data for maintenance and safety. We will limit that access to what is necessary.</p>
      </section>

      <section>
        <h2>Files and storage</h2>
        <p>
          Photos, videos, audio and avatars are stored in private storage buckets. Files are retrieved with short-lived signed links and access is limited by the same couple-only rules.
        </p>
      </section>

      <section>
        <h2>AI features</h2>
        <p>
          Some features (such as the AI Love Mediator and Romantic Assistant) use an AI service. Your chat messages and other content are <strong>not</strong> sent to AI automatically.
          Text is sent for AI processing only when you actively submit it to an AI feature, and only that text is sent. [Name the AI provider(s) and describe their retention terms before launch.]
        </p>
      </section>

      <section>
        <h2>Disconnecting and deleting</h2>
        <ul>
          <li>
            <strong>Disconnecting from your partner:</strong> your partner is notified and the shared space is archived. The data is kept but is no longer readable by either of you in the app.
            You can then create or join a new couple.
          </li>
          <li>
            <strong>Deleting your account:</strong> your sign-in, profile, private details, notifications, messages you sent, journal entries and wishlist items are deleted. Items you created
            for the shared space (such as memories, calendar events, drawings and scrapbook pages) may remain in the archived space without your name attached.
          </li>
          <li>You can download a copy of your data from Settings → Data &amp; account at any time while you are connected.</li>
        </ul>
        <p>[Retention periods for backups and logs to be confirmed before launch.]</p>
      </section>

      <section>
        <h2>Age requirement</h2>
        <p>You must be at least 13 years old to use True Lover. If you enter a date of birth, we check it meets this requirement. We do not knowingly allow children under 13 to use the service.</p>
      </section>

      <section>
        <h2>Your choices and rights</h2>
        <p>
          You can edit your details, change visibility and notification settings, block or report your partner, export your data, and delete your account in Settings. Depending on where you live
          you may have additional rights (access, correction, deletion, objection). Contact us at the address above to exercise them.
        </p>
      </section>

      <section>
        <h2>Notifications and cookies</h2>
        <p>
          Notifications are shown inside the app. Browser push notifications are not currently offered. We use local storage and cookies only for signing you in and remembering preferences such as your theme.
        </p>
      </section>

      <section>
        <h2>Changes</h2>
        <p>We will update this policy if our practices change and will tell you about significant changes. See also our <Link to="/terms" className="text-primary underline-offset-4 hover:underline">Terms of Service</Link>.</p>
      </section>
    </LegalLayout>
  )
}
