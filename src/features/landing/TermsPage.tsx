import { Link } from 'react-router-dom'
import { LegalLayout } from './LegalLayout'

export default function TermsPage() {
  return (
    <LegalLayout title="Terms of Service" updated="[date to be set before launch]">
      <section>
        <h2>Agreeing to these terms</h2>
        <p>By creating an account or using True Lover you agree to these terms and to our <Link to="/privacy" className="text-primary underline-offset-4 hover:underline">Privacy Policy</Link>. If you don&apos;t agree, please don&apos;t use the service.</p>
      </section>

      <section>
        <h2>Who can use True Lover</h2>
        <ul>
          <li>You must be at least 13 years old, and old enough to consent to these terms where you live.</li>
          <li>You need your own account. Don&apos;t share your password.</li>
          <li>A couple has exactly two members. You can be connected to one partner at a time.</li>
        </ul>
      </section>

      <section>
        <h2>Your content</h2>
        <p>
          You keep ownership of what you post. You give us the limited permission needed to store it and show it to your partner so the service works. Only post content you have the right to share,
          and respect your partner&apos;s privacy: don&apos;t share their content outside the app without their consent.
        </p>
      </section>

      <section>
        <h2>Acceptable use</h2>
        <ul>
          <li>No harassment, threats, abuse, or sharing of someone&apos;s intimate content without consent.</li>
          <li>No illegal content, spam, or attempts to break, probe or overload the service.</li>
          <li>No impersonation, and no use of the service to monitor or control another person.</li>
        </ul>
        <p>If your partner behaves in a way that makes you uncomfortable, you can block or report them in Settings → Privacy, or disconnect at any time.</p>
      </section>

      <section>
        <h2>AI features</h2>
        <p>
          AI responses are generated automatically and may be inaccurate or unsuitable. They are not professional relationship, medical, legal or mental-health advice.
          If you are in danger or in crisis, contact local emergency services or a qualified professional.
        </p>
      </section>

      <section>
        <h2>Love Points and rewards</h2>
        <p>Love Points, levels, streaks and rewards are for fun between partners. They have no cash value and cannot be exchanged for money.</p>
      </section>

      <section>
        <h2>Disconnecting and ending your account</h2>
        <p>
          You can disconnect from your partner or delete your account in Settings → Data &amp; account. What happens to your data is described in the Privacy Policy. We may suspend or end accounts that breach these terms.
        </p>
      </section>

      <section>
        <h2>Availability and liability</h2>
        <p>
          The service is provided &quot;as is&quot; without warranties, and we may change or discontinue features. To the extent the law allows, we are not liable for indirect or consequential losses.
          [Liability, governing law and dispute terms to be completed by counsel.]
        </p>
      </section>

      <section>
        <h2>Contact</h2>
        <p>[Company name, address and contact email to be added.]</p>
      </section>
    </LegalLayout>
  )
}
