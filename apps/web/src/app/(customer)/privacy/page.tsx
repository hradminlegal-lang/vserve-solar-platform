export const metadata = { title: 'Privacy notice', alternates: { canonical: '/privacy' } };

/** Draft. To be replaced by the notice approved by VServe's Data Protection Officer. */
export default function PrivacyPage() {
  return (
    <article className="mx-auto flex max-w-prose flex-col gap-3">
      <h1 className="font-display text-2xl font-extrabold">Privacy notice</h1>
      <p className="rounded-lg bg-sunken px-3 py-2 text-sm">
        Draft for review. The final notice will name our Data Protection Officer and how to reach
        them.
      </p>
      <h2 className="font-bold">What we collect</h2>
      <p>
        Your email, and if you add them, your name, mobile number, address, electricity bills and
        the results you save from our calculators.
      </p>
      <h2 className="font-bold">Why</h2>
      <p>
        To run your account, save your results, and share your energy profile with a solar company
        when you ask us to. We do not sell your data.
      </p>
      <h2 className="font-bold">Who sees it</h2>
      <p>
        Only you, until you share it. A company you share with sees it until you stop sharing or the
        share expires. Our staff see it only to give support or check for fraud.
      </p>
      <h2 className="font-bold">The marketplace</h2>
      <p>
        If you ask technicians for a price, the ones VServe checked see your words, your photo, your
        barangay and city, and how far it is. If you ask for solar offers, the companies asked see
        your roof, your use and your budget. Everyone sees your city, the work or your use and
        budget only if you tick “Show it in the marketplace”, and you can stop that at any time.
        Your address and phone number go only to the technician you pick and pay, or to the
        companies that take your request.
      </p>
      <h2 className="font-bold">Sunny, the AI helper</h2>
      <p>
        Sunny uses Gemini, an AI by Google. When it is switched on, what you type goes to Google
        after we take out emails, links and long numbers. If you ask Sunny to read a bill or a
        certificate, the photo goes to Google too. We do not keep the chat or the photo, only how
        many times Sunny was used. Government IDs never go to AI.
      </p>
      <h2 className="font-bold">Your rights</h2>
      <p>
        Under the Data Privacy Act of 2012 (Republic Act 10173) you can ask to see, correct or
        delete your data, and you can withdraw consent.
      </p>
    </article>
  );
}
