# Battleships — Team Wars

Multiplayer 10x10 Battleships with five ships per team, automatic server-side random fleet placement, untimed majority-vote attacks, and no islands. Each player receives one publicly revealed Peek per entire match. Live attack votes identify players by name on both teams' grids. The latest incoming enemy attack is outlined on each team's own grid.

## Deploy

Connect this repository to a Render Web Service. Build: `npm install`. Start: `npm start`. Configure a private `HOST_KEY` environment variable. Players use `/` with a room code (or `/` with `?room=CODE`), and the Game Master uses `/host.html` to create or reopen a room.

Game state is in memory and resets on server restart. Test multiplayer gameplay before using for an event.

## Game Master player controls

The authenticated Game Master screen includes a **Kick** button beside each player, **Clear disconnected**, and **Remove all players**.

- **Kick** removes the selected player and their outstanding vote, invalidates their session token, disconnects their active connection, and recalculates the current voting majority if needed. A removed player can join again in the lobby with their own chosen name; they cannot silently resume the removed session.
- **Clear disconnected** removes all currently offline registrations without interrupting connected players or resetting a game.
- **Remove all players** clears all registrations and disconnects everyone, and is permitted **only in the lobby**. Use the existing **Reset game** control first if you intend to discard an in-progress or finished game.
- On a normal browser reconnect, players now use a token-only resume instead of registering as `Returning player`. Expired tokens are cleared locally, allowing a fresh named join.

These controls are server-authorized using the existing `HOST_KEY`. Player IDs used by Kick are visible only in the authenticated Game Master view.

## Team target locks and sunk ships

- On **Enemy waters**, any registered player can **Shift-click or right-click a legal, unshot water square** to lock it for their entire team. Any teammate can unlock it using the same interaction. Locking and unlocking is also available through the Lock mode button (click/tap).
- Locked squares appear **grey with 🔒**, synchronize instantly to all teammates, and are not offered as valid targets or accepted as votes by the server. Locking a square clears outstanding votes on that square without triggering an attack.
- Locks are private to each team, may be changed during battle or pause (even when it is not that team's turn), and are cleared on game reset. Previously attacked squares cannot be locked.
- **Recommended method:** click the two-position **VOTE / LOCK** switch above Enemy waters to enable **LOCK MODE ON**. Click or tap any unshot square to lock/unlock, including during the other team's turn. Flip the switch back to VOTE to return to voting. A normal click votes only in Vote mode and only on your team's turn. Shift-click/right-click remain optional shortcuts.
- The grid uses persistent delegated event handlers rather than attaching a handler to each square after every redraw, and the frontend assets have versioned URLs to prevent stale cached scripts.
- When every square of an enemy ship has been hit, **all its segments become a connected crimson hull** on the enemy board. The server reveals only fully sunk ships, not undiscovered ship positions. Hover a sunk segment to see the ship name.

## Coordinates, turn status and endgame screens

- All 10x10 boards use chess-style **external-only** coordinate labels: letters **A–J** increase left to right; numbers **10–1** descend from top to bottom. The top-left square is **A10**, the bottom-right is **J1**. Empty grid squares contain no coordinate text; their coordinates remain available to screen readers and on hover. Attack logs follow the same convention.
- The redundant yellow **Vote for attack target** text was removed so it cannot push the Enemy Waters grid sideways. Voting status now stays under that grid.
- Players see **YOU / ENEMY** battle status and a prominent **YOUR TURN / ENEMY TURN** banner rather than Blue/Red battle labels. Blue and Red remain internal identifiers and remain visible on the GM screen for team administration.
- At game end, players on the winning team see an animated fireworks/explosion **YOU WIN!** screen. Players on the losing team see a skull-and-crossbones pirate flag **YOUR FLEET IS SUNK** defeat screen. Both have a **View battlefield** button; reduced-motion preferences disable the animation.
- The underlying server-authoritative ship, voting, locking and victory rules remain unchanged.

## Naval Command Center design (November 2026)

The player interface uses an immersive, responsive tactical command-center layout: a dramatic live turn banner, a fully animated CSS sonar display, two 10x10 tactical grids, fleet-damage meters, team strength panels, teammate presence, and a timestamped combat log. The Game Master interface remains authenticated and preserves all game controls.

- **Radar is functional:** it continuously sweeps while battle is active and plots blips for confirmed incoming and outgoing shots, distinguishing hits from misses. It never scans or reveals undiscovered enemy ship locations. The scan state and contact count update from server state. Motion stops for players who enable Reduced Motion.
- **Battle event timestamps:** the server records the time, attacking team, internal square, result (HIT/MISS/SUNK), and sunken ship name if applicable. The player and Game Master logs display time in the viewer's local time zone as `HH:MM:SS`, with the normal chess-style A-J/10-1 coordinates.
- **Retired features:** the intelligence feed and team chat were intentionally removed from both the interface and server event/state handlers. Neither feature is retained as a hidden stream.
- All previous mechanics remain: automatically generated five-ship fleets, vote-majority attacks, team-wide square locks, ship silhouettes, sunk hull highlighting, pause/resume, protected Game Master management, and victory/defeat effects.
- Use the isolated GitHub Actions test workflow for the automated Chromium browser smoke test and Socket.IO multiplayer integration suite. Those are separate from visual testing of the Render deployment.

The design deliberately uses CSS/SVG-style elements rather than external art services or trackers. No secrets are included in the repository.

## Game Master grid visibility

The authenticated Game Master dashboard is **observer-only** and cannot join either team, vote, or lock attack squares. The old Game Master player registration and player station have been removed from both the interface and server.

- The **Show team grids / Hide team grids** button controls the visibility of the Blue and Red fleet grids, which are **hidden by default**.
- When the grids are hidden, the Game Master still has full access to **Start, Pause, Resume, Reset**, **Kick**, **Clear disconnected**, **Remove all players**, the player roster, and the timestamped battle log.
- Revealing the grids does not alter any game state. It changes the authenticated host interface only, never player views or the server's fleet rules.
- Hidden grids remain private Game Master data behind the existing HOST_KEY authentication; hiding them is a display preference, not an additional security boundary.
- The isolated Chromium test checks that the grids can be shown/hidden and that administration remains available; the multiplayer test checks that the Game Master cannot cast votes as a player.

## Sonar sweep and ping

The tactical radar continuously sweeps clockwise during active battles (one revolution every 4.5 seconds). A visual echo ring radiates from its center once per revolution, and confirmed incoming/outgoing shots remain plotted as pulsing contacts. It does **not** reveal hidden enemy ships. The visible sweep keeps rotating while a player is in the dashboard, including before a match starts. Echo pulses and audible pings remain reserved for active battles.

- Sound is muted by default. A player can press **ENABLE PING** in their radar panel to permit a low-volume synthesized sonar tone.
- The Web Audio sound is generated locally, after a deliberate user click; it is never streamed, auto-played on initial load, or sent to other players. After activation the sonar chirps occasionally, roughly every 9–14 seconds, and can be muted at any time.
- The visual echo respects the system's reduced-motion setting and audio does not play while the tab is hidden or the battle is inactive.

## Shared battle-result audio

Whenever a server-confirmed attack resolves, **all connected players on both teams and the Game Master** receive a short sound effect:

- **HIT** or **SUNK**: a short, layered explosion (noise crackle plus bass thump).
- **MISS**: a fast falling whistle and filtered-air swoosh, like a passing projectile.
- These sounds are synthesized locally via the Web Audio API in `public/battle-audio.js` and do not require external sound files, a CDN, or any additional server events.
- Battle effects are **enabled by default** but browsers require a first user interaction (such as entering the game or signing in) before audio can start. A separate **BATTLE FX ON/OFF** control is available on player and Game Master screens, with the mute preference saved locally. Sonar ping remains separately opt-in.
- Sound events are derived only from the timestamped, server-authoritative public battle-event stream. Previously recorded events are not replayed on reconnect; there is no sound on vote changes or locks, only when shots resolve.
- Muting affects only that browser; it does not disable effects for teammates or opponents. Browser/device sound restrictions can still prevent playback.

## Multiple simultaneous game rooms

Game Masters can run independent matches on the same Node/Socket.IO deployment.

1. Open `/host.html`, enter the server's `HOST_KEY`, and click **Create Game Room**. The server generates a unique six-character room code (using non-ambiguous letters and digits).
2. Click **Copy Player Link** to share a pre-filled `https://your-render-url/?room=ABCDEF` invitation, or give players the code to enter at `/`. Players enter their names and join the correct room before the match starts.
3. The Game Master starts, pauses, resumes, resets, and administers **only that room**. Multiple hosts with the key can use **Open Existing Room** with a room code to reconnect to its Game Master console.
4. Each room has isolated Blue/Red rosters, generated fleets, shots, locks, vote majorities, phases, turn state, battle history and sound-result events. Player names may repeat across different rooms. Game Master grids are still hidden by default.
5. Player reconnect tokens resolve to their original room automatically. A socket cannot join two rooms or use a player token in another room. Authenticated Game Masters cannot play/vote; actions are scoped server-side.

**Deployment limitation:** Rooms live in Node.js memory, so a Render restart/redeploy clears all active rooms. The implementation expects **one running Node instance**: for multiple Render instances, add an external shared state store and Socket.IO adapter before scaling horizontally. There is no permanent room storage or cross-instance synchronization yet. Avoid deploying while matches are in progress. Room codes are invitation identifiers, not passwords; only the private `HOST_KEY` grants Game Master access.

Automated multiplayer tests now create two independent rooms, run both battles simultaneously, and check that shots, event logs, resets, player access and administrator actions do not cross rooms. Chromium tests cover host room creation/reopening and player invitation URL entry.

## Automatic cleanup of abandoned game rooms

A game room is automatically deleted **60 minutes after the last connected player and Game Master disconnects**. As long as at least one participant (player or authenticated Game Master) is connected, the room remains active regardless of game duration or voting inactivity.

- Disconnecting the final participant starts one idle countdown. Additional disconnect notifications do not extend it.
- A player resuming with a valid token, or a Game Master reopening the room with the `HOST_KEY`, immediately cancels the pending expiry. The room and all match progress stay intact.
- If nobody reconnects during the countdown, the server cancels its game timer, deletes the room and its roster/battle state, and removes **every player token for that room** from the server's reconnect-token map. Old codes and tokens can no longer reopen it.
- The default is 60 minutes. The optional Render environment variable `ROOM_IDLE_MINUTES` can override the duration; leave it unset for the recommended default. A short fractional duration is used **only by the isolated automated test**.
- Rooms are still stored only in one Node process's memory: a Render restart clears them immediately, regardless of the idle timeout.

The isolated test `tests/room-cleanup.js` runs a second temporary local server with a shortened timeout and verifies expiration, complete token invalidation, reconnect cancellation, and independence from other occupied rooms. It is part of the GitHub Actions multiplayer workflow.

## Named live votes, public Peek outcomes and final fleet reveal

**Each player's one Peek per game is now public.** The player selects **PEEK** and an enemy square; the server reveals HIT or MISS to *everyone in the same game room*, including both teams and the authenticated Game Master. A small red square means HIT and a small yellow square means MISS. Both teams see each other's peek locations and results, with the peeking player's name. Peek does not fire a shot or consume a turn, and the per-player allowance never refreshes during a match. Resetting and starting a new match restores the allowance.

**Voting is no longer anonymous.** Every live attack vote is associated with its player's callsign. Both teams see exactly who is voting for each coordinate on the appropriate grid, plus full names in the vote-roster strip below the grid. Vote selections and identities update immediately when players change votes, get disconnected, or targets are locked, and disappear when the attack resolves. The underlying majority-vote rule is unchanged.

**When a match finishes**, the server sends the complete enemy fleet placements to every player. The enemy grid reveals all five ships, including untouched ship segments and ships that remained afloat. Prior to the finished state, only already-sunk enemy hulls are revealed; unrevealed ship locations stay protected.

The Game Master still cannot participate as a player. Room isolation, team target locks, automatic fleets, radar/battle audio, and 60-minute empty-room expiration are preserved.

## Damaged versus sunk ship markings

A ship that is **still afloat** shows an **✕** on each segment struck by a confirmed attack. When its **last remaining segment** is hit, the full destroyed ship switches from X marks to a single connected bow-to-stern silhouette: horizontal **◀━▶** (with repeated **━** for longer ships) or vertical **▲┃▼** (with repeated **┃**). Destroyed hulls retain a strong red damaged background. This applies to the defender's own grid, the attacking team's grid once the ship is sunk, and the authenticated Game Master grids. After the game, surviving enemy ships are revealed; already-hit segments of surviving ships still show X marks. The change is visual only, preserving server-side hit and sink determination.
