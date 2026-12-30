/* eslint-env browser */
/* eslint-disable no-await-in-loop -- the messages must arrive in order */
// Sends the test messages of flows 06 to 10 to the encrypted room that is open
// in this browser tab. Paste it in the browser console of the web client, then
// run a set, for example: await sendTestMessages('long-text')
//
// It needs a test workspace, a test room and a test account: the set
// 'long-username' changes the username of the account until 'restore-username'.
(() => {
  const FILLER = 'lorem ipsum dolor sit amet '.repeat(60);
  const LONG_ID = 'L'.repeat(300);
  const SAVED_IDS = 'qa-e2ee-search-ids';
  const SAVED_USERNAME = 'qa-e2ee-search-username';

  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const long = (unit) => unit.repeat(Math.floor(65000 / unit.length));
  const numbered = (word, count) =>
    Array.from({ length: count }, (_, i) => ({ text: `${word} ${i + 1}` }));

  const request = async (path, body) => {
    for (;;) {
      const response = await fetch(`/api/v1/${path}`, {
        method: body ? 'POST' : 'GET',
        headers: {
          'Content-Type': 'application/json',
          'X-Auth-Token': localStorage.getItem('Meteor.loginToken'),
          'X-User-Id': localStorage.getItem('Meteor.userId'),
        },
        ...(body && { body: JSON.stringify(body) }),
      });
      if (response.status !== 429) {
        const result = await response.json();
        if (!result.success) throw new Error(`${path}: ${result.error}`);
        return result;
      }
      await wait(1000);
    }
  };

  const openRoom = async () => {
    const name = location.pathname.split('/')[2];
    const { room } = await request(`rooms.info?roomName=${name}`);
    const e2eRoom = await window.__rocketChatE2E.getInstanceByRoomId(room._id);
    if (!e2eRoom) throw new Error('Open an encrypted room and unlock it first');
    return { rid: room._id, e2eRoom };
  };

  const send = async (messages) => {
    const { rid, e2eRoom } = await openRoom();
    const ids = [];
    for (const { text, id } of messages) {
      const content = await e2eRoom.encryptMessageContent({ msg: text });
      const { message } = await request('chat.sendMessage', {
        message: {
          rid,
          msg: '',
          t: 'e2e',
          e2e: 'pending',
          content,
          ...(id && { _id: id }),
        },
      });
      ids.push(message._id);
    }
    return ids;
  };

  const rename = (username) =>
    request('users.updateOwnBasicInfo', { data: { username } });

  const SETS = {
    'old-messages': () => send(numbered('oldword', 22)),

    'long-text': () =>
      send([
        { text: `longmarks ${long('\u0301')}${'\u0316'.repeat(500)}` },
        { text: `longkana ${long('\uFF9E\u0334')}` },
        { text: `longjoined ${long('\u0F73\u{16D68}')}` },
        { text: `longligature ${long('\uFDFA').slice(0, 20000)}` },
        { text: `longwords ${long('lorem ipsum ')}` },
      ]),

    'repeated-word': () =>
      send(Array.from({ length: 5 }, () => ({ text: long('zebra ') }))),

    'long-id': () =>
      send([
        { text: 'badid', id: `${LONG_ID}${Date.now()}` },
        ...numbered('newid', 3),
      ]),

    // The server writes a new username into all messages of the account, so the
    // long one must stay until the desktop app has indexed the room.
    'long-username': async () => {
      const { username } = await request('me');
      if (username.length < 300) localStorage.setItem(SAVED_USERNAME, username);
      await rename('u'.repeat(300));
      return send(numbered('longname', 3));
    },

    'restore-username': async () => {
      await rename(localStorage.getItem(SAVED_USERNAME));
      return [];
    },

    'before-close': async () => {
      const ids = await send([
        ...numbered('delword', 5),
        { text: 'delword with a long id', id: `${LONG_ID}${Date.now()}` },
      ]);
      localStorage.setItem(SAVED_IDS, JSON.stringify(ids));
      return ids;
    },

    'while-closed': async () => {
      const { rid } = await openRoom();
      const ids = JSON.parse(localStorage.getItem(SAVED_IDS));
      const deleted = [ids[0], ids[1], ids[5]];
      for (const msgId of deleted) {
        await request('chat.delete', { roomId: rid, msgId });
      }
      return deleted;
    },

    'previews': async () => {
      const accents = `ω${'\u0315'.repeat(32)}\u0300`;
      const ids = await send([
        { text: `cat ${FILLER} the cat cats` },
        { text: `μαθημα ${FILLER} μάθημα` },
        { text: `alpha ${FILLER} alpha ${'x'.repeat(60)} beta` },
        { text: `${FILLER}${'\u0301'.repeat(200)}giraffe` },
        { text: `${'x'.repeat(95)}.${'회의일정'.normalize('NFD')} ${FILLER}` },
        { text: `${'x'.repeat(94)}.${accents} ${FILLER}` },
      ]);
      console.log(`Search text of flow 08, step 8: ${accents}`);
      return ids;
    },

    // The same calls as the dialog 'Reset encryption keys', which the client
    // shows only to a room owner who has no key. This page then keeps the new
    // key until 'send-key', so the messages always arrive before it.
    'reset-key': async () => {
      const { rid, e2eRoom } = await openRoom();
      const e2e = window.__rocketChatE2E;
      clearInterval(e2e.keyDistributionInterval);
      e2e.keyDistributionInterval = null;
      const { e2eKey, e2eKeyId } = await e2eRoom.resetRoomKey();
      await request('e2e.resetRoomKey', { rid, e2eKey, e2eKeyId });
      return send(numbered('resetword', 3));
    },

    'send-key': async () => {
      await window.__rocketChatE2E.initiateKeyDistribution();
      return [];
    },
  };

  window.sendTestMessages = async (name) => {
    if (!SETS[name]) {
      throw new Error(`Unknown set. Use: ${Object.keys(SETS).join(', ')}`);
    }
    const ids = await SETS[name]();
    console.log(`${name}: done, ${ids.length} messages`);
  };
  console.log(`Ready. Sets: ${Object.keys(SETS).join(', ')}`);
})();
