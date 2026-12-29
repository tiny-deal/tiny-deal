// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The privacy page, in the gear sheet's About (About.tsx), in the owner's words (2026-10-18). The decisions it
 * describes are docs/records.md's, and every sentence here must stay true of what the code does. Change the code,
 * change this page first.
 */
export function PrivacyPage() {
  return (
    <div className="about__prose">
      <p>
        <b>What is recorded:</b> Each game, the cards dealt and played, bids and calls, game results, what level each AI
        played at, the date, and the app’s version. We use the records to tune how the AIs play, to check how strong they
        are against people, and to see which games people enjoy. They are not sold or shared.
      </p>
      <p>
        <b>Never recorded:</b> names, room codes, move timing, or anything about your device. There are no accounts and no
        ads, and the site keeps no access logs.
      </p>
      <p>
        We can see games as they are played, unless you choose Private, and game recordings are used for app development
        and usage research.
      </p>
      <p>
        <b>Counting visits.</b> This is a free game made for fun, and we like to know if people are finding it and coming
        back. So your browser keeps a small note: the week you first came, the last day you came, how many days you’ve
        been, and if you played that day. It works like a cookie, but it has no ID in it, and it clears itself after 13
        months.
      </p>
      <p>
        Once a day your browser uses that note to tell us things like “new today” or “back after a week”, and if you came
        from an invite to a table. When you finish a hand, it tells us that somebody played today. We add one to a total
        and throw the message away. We can see that three new people came on Saturday and two came back on Sunday. We
        can’t see who they were, and no other company gets the counts. To stop it, choose Private, which also deletes the
        note.
      </p>
      <p>
        <b>Privacy Modes.</b> <i>Default</i>: your games are recorded, anonymously. <i>Private</i>: your visits
        are not counted and your solo games are not recorded; at a table you vote not to record the game, which is not recorded if at least half its people vote
        so, and if it is recorded anyway, your seat is anonymous. <i>Keep stats</i>: your recorded games are linked to
        this device with a persistent ID for gameplay analysis.
      </p>
      <p>
        <b>Keep stats</b> makes a random ID on this device, which works like a password for your games. The server keeps
        only a scramble of it (a hash), so nobody who reads the records can act as you. Leaving Keep stats asks whether
        to unlink your past games, which leaves them in the records, anonymous, or to delete them. An anonymous game
        can’t be deleted by anyone, because nothing ties it to you.
      </p>
      <p>
        <b>Tables with friends.</b> While a table is open, the server keeps its seats and the names people chose, to run
        it. They are gone six hours later, and none of it goes into a record.
      </p>
      <p>
        <b>Feedback</b> sends what you write and the details shown to you before you send it, and nothing else. It is
        anonymous both ways: we can’t reply.
      </p>
      <p>
        <b>On this device only:</b> your settings, a solo game in progress, so it can resume, and the note about your
        visits.
      </p>
    </div>
  );
}
