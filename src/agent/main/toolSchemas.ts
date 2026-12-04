/**
 * The arguments of each read tool that the workspace MCP server can list, taken from the route
 * validators of Rocket.Chat core. A server that lists a tool with no arguments still gets an agent
 * that knows them. Source: core develop at ee40f08697 with RocketChat/Rocket.Chat#44134, so an
 * older server can refuse a key that this table lists.
 */
export type KnownToolSchema = {
  /** The summary and description of the route. */
  about?: string;
  properties: Record<string, unknown>;
  required?: string[];
};

export const KNOWN_TOOL_SCHEMAS: Record<string, KnownToolSchema> = {
  get_channels_history: {
    about:
      'Get the message history of a channel\n\nReturns the messages of the public channel or omnichannel room identified by `roomId` or by `roomName`, newest first. It returns only messages sent before `latest` (default: now) and, when `oldest` is set, after `oldest`, `count` at a time after skipping `offset`. Thread replies that were not also sent to the channel are left out unless `showThreadMessages` is `true`.',
    properties: {
      roomId: {
        type: 'string',
        minLength: 1,
        description:
          'The ID of the channel. Send `roomId` or `roomName`, not both.',
      },
      latest: {
        type: ['string', 'null'],
        minLength: 1,
        description:
          'A date-time string, such as ISO 8601 `2024-01-31T12:00:00.000Z`. Returns only messages sent before it. The default is now.',
      },
      showThreadMessages: {
        type: ['string', 'null'],
        enum: ['false', 'true'],
        description:
          '`true` also returns the thread replies that were not sent to the room. The default is `false`.',
      },
      oldest: {
        type: ['string', 'null'],
        minLength: 1,
        description:
          'A date-time string, such as ISO 8601 `2024-01-31T12:00:00.000Z`. Returns only messages sent after it.',
      },
      inclusive: {
        type: ['string', 'null'],
        enum: ['false', 'true'],
        description:
          '`true` also returns the messages sent exactly at `latest` or `oldest`.',
      },
      unreads: {
        type: ['string', 'null'],
        enum: ['true', 'false'],
        description:
          '`true` adds `firstUnread` and `unreadNotLoaded` to the response when `oldest` is set. `unreadNotLoaded` counts the messages after `oldest` that are older than this page, and `firstUnread` is the oldest of them.',
      },
      count: {
        type: ['integer', 'null'],
        minimum: 0,
        description:
          'How many items to return. Each workspace sets a maximum page size and lowers any larger value to it, so a response can hold fewer items than asked for. When omitted, the workspace default page size is used. Zero returns every item if the workspace allows it, and the default page size otherwise.',
      },
      offset: {
        type: ['integer', 'null'],
        minimum: 0,
        description: 'How many items to skip before this page.',
      },
      sort: {
        type: ['string', 'null'],
        description: 'Ignored. The messages are always newest first.',
      },
      roomName: {
        type: 'string',
        minLength: 1,
        description:
          'The name of the channel. Send `roomId` or `roomName`, not both.',
      },
    },
  },
  get_chat_getDiscussions: {
    about:
      'List discussions started in a room\n\nReturns the messages that started a discussion in a room, newest first, paged with `count` and `offset`. Each message has the discussion room id in `drid`. Use `text` to filter by message text.',
    properties: {
      roomId: {
        type: 'string',
        minLength: 1,
      },
      text: {
        type: 'string',
        description:
          'Keeps only the discussions whose starting message contains this text. The match ignores case.',
      },
      count: {
        type: ['integer', 'null'],
        minimum: 0,
        description:
          'How many items to return. Each workspace sets a maximum page size and lowers any larger value to it, so a response can hold fewer items than asked for. When omitted, the workspace default page size is used. Zero returns every item if the workspace allows it, and the default page size otherwise.',
      },
      offset: {
        type: ['integer', 'null'],
        minimum: 0,
        description: 'How many items to skip before this page.',
      },
    },
    required: ['roomId'],
  },
  get_chat_getMentionedMessages: {
    about:
      'List messages that mention the caller\n\nReturns the messages of a room that mention the username of the calling user, newest first unless `sort` is sent, paged with `count` and `offset`. The caller must have access to the room.',
    properties: {
      roomId: {
        type: 'string',
        minLength: 1,
      },
      count: {
        type: ['integer', 'null'],
        minimum: 0,
        description:
          'How many items to return. Each workspace sets a maximum page size and lowers any larger value to it, so a response can hold fewer items than asked for. When omitted, the workspace default page size is used. Zero returns every item if the workspace allows it, and the default page size otherwise.',
      },
      offset: {
        type: ['integer', 'null'],
        minimum: 0,
        description: 'How many items to skip before this page.',
      },
      sort: {
        type: ['string', 'null'],
        description:
          'A JSON-encoded object that maps message fields to 1 (ascending) or -1 (descending), for example `{"ts":-1}`. The default is `{"ts":-1}`, newest first.',
      },
    },
    required: ['roomId'],
  },
  get_chat_getMessage: {
    about:
      'Get a message by id\n\nReturns one message by its id. The caller must have access to the room of the message.',
    properties: {
      msgId: {
        type: 'string',
        minLength: 1,
        description: 'The message id.',
      },
    },
    required: ['msgId'],
  },
  get_chat_getPinnedMessages: {
    about:
      'List pinned messages in a room\n\nReturns the pinned messages of a room, paged with `count` and `offset`. The caller must have access to the room.',
    properties: {
      roomId: {
        type: 'string',
        minLength: 1,
      },
      count: {
        type: ['integer', 'null'],
        minimum: 0,
        description:
          'How many items to return. Each workspace sets a maximum page size and lowers any larger value to it, so a response can hold fewer items than asked for. When omitted, the workspace default page size is used. Zero returns every item if the workspace allows it, and the default page size otherwise.',
      },
      offset: {
        type: ['integer', 'null'],
        minimum: 0,
        description: 'How many items to skip before this page.',
      },
      sort: {
        type: ['string', 'null'],
      },
    },
    required: ['roomId'],
  },
  get_chat_getStarredMessages: {
    about:
      'List messages the caller starred\n\nReturns the messages of a room that the calling user starred, newest first unless `sort` is sent, paged with `count` and `offset`. The caller must have access to the room.',
    properties: {
      roomId: {
        type: 'string',
        minLength: 1,
      },
      count: {
        type: ['integer', 'null'],
        minimum: 0,
        description:
          'How many items to return. Each workspace sets a maximum page size and lowers any larger value to it, so a response can hold fewer items than asked for. When omitted, the workspace default page size is used. Zero returns every item if the workspace allows it, and the default page size otherwise.',
      },
      offset: {
        type: ['integer', 'null'],
        minimum: 0,
        description: 'How many items to skip before this page.',
      },
      sort: {
        type: ['string', 'null'],
        description:
          'A JSON-encoded object that maps message fields to 1 (ascending) or -1 (descending), for example `{"ts":-1}`. The default is `{"ts":-1}`, newest first.',
      },
    },
    required: ['roomId'],
  },
  get_chat_getThreadMessages: {
    about:
      'List the replies in a thread\n\nReturns the replies of a thread, without its first message, oldest first unless `sort` is sent, paged with `count` and `offset`. Send `aroundId` to get the page that has that reply near its middle; the response `offset` then tells where that page starts. Fails when threads are disabled in the workspace.',
    properties: {
      tmid: {
        type: 'string',
        minLength: 1,
        description:
          'The thread id, which is the id of the first message of the thread.',
      },
      aroundId: {
        type: ['string', 'null'],
        minLength: 1,
        description:
          'The id of a reply in this thread. Returns the page that has this reply near its middle, oldest first, and ignores `offset` and `sort`. The thread id returns the first page.',
      },
      count: {
        type: ['integer', 'null'],
        minimum: 0,
        description:
          'How many items to return. Each workspace sets a maximum page size and lowers any larger value to it, so a response can hold fewer items than asked for. When omitted, the workspace default page size is used. Zero returns every item if the workspace allows it, and the default page size otherwise.',
      },
      offset: {
        type: ['integer', 'null'],
        minimum: 0,
        description: 'How many items to skip before this page.',
      },
      sort: {
        type: ['string', 'null'],
        description:
          'A JSON-encoded object that maps message fields to 1 (ascending) or -1 (descending), for example `{"ts":-1}`. The default is `{"ts":1}`, oldest first.',
      },
    },
    required: ['tmid'],
  },
  get_chat_getThreadsList: {
    about:
      'List threads in a room\n\nReturns the first message of each thread in a room, paged with `count` and `offset`, ordered by latest reply first unless `sort` is sent. Use `type` to keep only the threads the caller follows or has unread, and `text` to filter by the text of the first message. Fails when threads are disabled in the workspace.',
    properties: {
      rid: {
        type: 'string',
        description: 'The room id.',
      },
      type: {
        type: ['string', 'null'],
        enum: ['following', 'unread'],
        description:
          '`following` keeps the threads the caller follows. `unread` keeps the threads with replies the caller has not read. When omitted, all threads are returned.',
      },
      text: {
        type: ['string', 'null'],
        description:
          'Keeps only the threads whose first message contains this text. The match ignores case.',
      },
      count: {
        type: ['integer', 'null'],
        minimum: 0,
        description:
          'How many items to return. Each workspace sets a maximum page size and lowers any larger value to it, so a response can hold fewer items than asked for. When omitted, the workspace default page size is used. Zero returns every item if the workspace allows it, and the default page size otherwise.',
      },
      offset: {
        type: ['integer', 'null'],
        minimum: 0,
        description: 'How many items to skip before this page.',
      },
      sort: {
        type: ['string', 'null'],
        description:
          'A JSON-encoded object that maps message fields to 1 (ascending) or -1 (descending), for example `{"ts":-1}`. The default is `{"tlm":-1}`, latest reply first.',
      },
    },
    required: ['rid'],
  },
  get_chat_search: {
    about:
      'Search messages in a room\n\nReturns the messages of a room that match `searchText`, newest first, paged with `count` and `offset`. The caller must have access to the room. The response has no `total`.',
    properties: {
      roomId: {
        type: 'string',
      },
      searchText: {
        type: 'string',
        description:
          'The words to search for. A value in the form `/pattern/flags` is a regular expression. Filters such as `from:username`, `mention:username`, `has:star`, `is:pinned`, `before:DD-MM-YYYY`, `after:DD-MM-YYYY` and `on:DD-MM-YYYY` can be mixed with the words.',
      },
      count: {
        type: ['integer', 'null'],
        minimum: 0,
        description:
          'How many items to return. Each workspace sets a maximum page size and lowers any larger value to it, so a response can hold fewer items than asked for. When omitted, the workspace default page size is used. Zero returns every item if the workspace allows it, and the default page size otherwise.',
      },
      offset: {
        type: ['integer', 'null'],
        minimum: 0,
        description: 'How many items to skip before this page.',
      },
    },
    required: ['roomId', 'searchText'],
  },
  get_chat_syncMessages: {
    about:
      'Sync changed and deleted room messages\n\nReturns the messages of a room that changed or were deleted after `lastUpdate`, with no limit, so one response can hold every change; changed messages come newest first by send time. For cursor paging, send `type` (`UPDATED` or `DELETED`) with `count` and `next` or `previous` instead of `lastUpdate`. `next` and `previous` are millisecond timestamp strings, such as the values in the `cursor` of the previous response, not ISO dates. For the first page, send `next` as `"0"` to start from the oldest change, or `previous` as the current time in milliseconds to start from the newest.',
    properties: {
      roomId: {
        type: 'string',
      },
      lastUpdate: {
        type: ['string', 'null'],
        description:
          'An ISO 8601 date-time. Returns every message changed or deleted after it, with no limit. Send either this or `type`. Do not send it with `next` or `previous`.',
      },
      fromTs: {
        type: 'string',
        format: 'iso-date-time',
        description:
          'An ISO 8601 date-time. Keeps only messages sent at or after it. Allowed only together with `lastUpdate`.',
      },
      count: {
        type: ['number', 'null'],
        description:
          'The page size for cursor paging. Used only with `next` or `previous`. The default is 20.',
      },
      next: {
        type: ['string', 'null'],
        description:
          'A cursor: a millisecond timestamp string, such as `cursor.next` from the previous response. Not an ISO date. Returns the items changed or deleted after it, oldest first. Requires `type`. Do not send it with `previous` or `lastUpdate`.',
      },
      previous: {
        type: ['string', 'null'],
        description:
          'A cursor: a millisecond timestamp string, such as `cursor.previous` from the previous response. Not an ISO date. Returns the items changed or deleted before it, newest first. Requires `type`. Do not send it with `next` or `lastUpdate`.',
      },
      type: {
        type: ['string', 'null'],
        enum: ['UPDATED', 'DELETED'],
        description:
          'Which list to page through with a cursor: `UPDATED` fills `updated` with changed messages, `DELETED` fills `deleted` with deleted ones. Send it with `count` and `next` or `previous`: without a cursor, the response is empty.',
      },
    },
    required: ['roomId'],
  },
  get_chat_syncThreadMessages: {
    about:
      'Sync changed and deleted replies in a thread\n\nReturns the replies of a thread that changed (`update`) or were deleted (`remove`) after `updatedSince`, with no limit. Fails when threads are disabled in the workspace.',
    properties: {
      tmid: {
        type: 'string',
        minLength: 1,
        description:
          'The thread id, which is the id of the first message of the thread.',
      },
      updatedSince: {
        type: 'string',
        format: 'iso-date-time',
        description:
          'An ISO 8601 date-time. Returns the replies changed or deleted after it.',
      },
      count: {
        type: ['integer', 'null'],
        minimum: 0,
        description:
          'How many items to return. Each workspace sets a maximum page size and lowers any larger value to it, so a response can hold fewer items than asked for. When omitted, the workspace default page size is used. Zero returns every item if the workspace allows it, and the default page size otherwise.',
      },
      offset: {
        type: ['integer', 'null'],
        minimum: 0,
        description: 'How many items to skip before this page.',
      },
      sort: {
        type: ['string', 'null'],
        description:
          'A JSON-encoded object that maps message fields to 1 (ascending) or -1 (descending), for example `{"ts":-1}`.',
      },
    },
    required: ['tmid', 'updatedSince'],
  },
  get_chat_syncThreadsList: {
    about:
      'Sync changed and deleted threads in a room\n\nReturns the first messages of the threads in a room that changed (`update`) or were deleted (`remove`) after `updatedSince`, with no limit. Fails when threads are disabled in the workspace.',
    properties: {
      rid: {
        type: 'string',
        minLength: 1,
        description: 'The room id.',
      },
      updatedSince: {
        type: 'string',
        format: 'iso-date-time',
        description:
          'An ISO 8601 date-time. Returns the threads changed or deleted after it.',
      },
    },
    required: ['rid', 'updatedSince'],
  },
  get_custom_user_status_list: {
    about:
      'List custom user statuses\n\nReturns a page of the custom user statuses defined in the workspace, sorted by name unless `sort` is sent.',
    properties: {
      count: {
        type: ['integer', 'null'],
        minimum: 0,
        description:
          'How many items to return. Each workspace sets a maximum page size and lowers any larger value to it, so a response can hold fewer items than asked for. When omitted, the workspace default page size is used. Zero returns every item if the workspace allows it, and the default page size otherwise.',
      },
      offset: {
        type: ['integer', 'null'],
        minimum: 0,
        description: 'How many items to skip before this page.',
      },
      sort: {
        type: ['string', 'null'],
        description:
          'A JSON-encoded object that maps status fields to 1 (ascending) or -1 (descending), for example `{"name":-1}`. The default is `{"name":1}`.',
      },
      name: {
        type: ['string', 'null'],
        description:
          'Keeps only the statuses whose name contains this text. The match ignores case.',
      },
      _id: {
        type: ['string', 'null'],
        description: 'Keeps only the status with this id.',
      },
    },
  },
  get_dm_files: {
    about:
      "List the files in a direct message\n\nReturns a page of the files uploaded to the direct message identified by `roomId` or by the other user's `username`, sorted by file name unless `sort` is sent. Thumbnails are left out.",
    properties: {
      roomId: {
        type: ['string', 'null'],
        description: 'The direct message room id. Send this or `username`.',
      },
      username: {
        type: ['string', 'null'],
        description:
          'The username of the other user in the direct message. Send this or `roomId`. If the caller has no direct message with this user yet, the server creates it.',
      },
      count: {
        type: ['integer', 'null'],
        minimum: 0,
        description:
          'How many items to return. Each workspace sets a maximum page size and lowers any larger value to it, so a response can hold fewer items than asked for. When omitted, the workspace default page size is used. Zero returns every item if the workspace allows it, and the default page size otherwise.',
      },
      offset: {
        type: ['integer', 'null'],
        minimum: 0,
        description: 'How many items to skip before this page.',
      },
      sort: {
        type: ['string', 'null'],
        description:
          'A JSON-encoded object that maps file fields to 1 (ascending) or -1 (descending), for example `{"uploadedAt":-1}`. The default is `{"name":1}`.',
      },
      name: {
        type: ['string', 'null'],
        description:
          'Keeps only the files whose name matches this regular expression. The match ignores case.',
      },
      typeGroup: {
        type: ['string', 'null'],
        description:
          'Keeps only the files whose MIME type has this first part, such as `image`, `video`, `audio` or `application`.',
      },
      onlyConfirmed: {
        type: 'boolean',
        description:
          '`true` leaves out the uploads that are not confirmed yet and still have an expiry date.',
      },
    },
  },
  get_dm_history: {
    about:
      'Get the message history of a direct message\n\nReturns the messages of the direct message `roomId`, newest first. It returns only messages sent before `latest` (default: now) and, when `oldest` is set, after `oldest`, `count` at a time after skipping `offset`. Thread replies that were not also sent to the room are left out unless `showThreadMessages` is `true`.',
    properties: {
      roomId: {
        type: 'string',
        minLength: 1,
        description: 'The direct message room id.',
      },
      latest: {
        type: 'string',
        minLength: 1,
        description:
          'A date-time string, such as ISO 8601 `2024-01-31T12:00:00.000Z`. Returns only messages sent before it. The default is now.',
      },
      showThreadMessages: {
        type: 'string',
        enum: ['false', 'true'],
        description:
          '`true` also returns the thread replies that were not sent to the room. The default is `false`.',
      },
      oldest: {
        type: 'string',
        minLength: 1,
        description:
          'A date-time string, such as ISO 8601 `2024-01-31T12:00:00.000Z`. Returns only messages sent after it.',
      },
      inclusive: {
        type: 'string',
        enum: ['false', 'true'],
        description:
          '`true` also returns the messages sent exactly at `latest` or `oldest`.',
      },
      unreads: {
        type: 'string',
        enum: ['true', 'false'],
        description:
          '`true` adds `firstUnread` and `unreadNotLoaded` to the response when `oldest` is set. `unreadNotLoaded` counts the messages after `oldest` that are older than this page, and `firstUnread` is the oldest of them.',
      },
      count: {
        type: ['integer', 'null'],
        minimum: 0,
        description:
          'How many items to return. Each workspace sets a maximum page size and lowers any larger value to it, so a response can hold fewer items than asked for. When omitted, the workspace default page size is used. Zero returns every item if the workspace allows it, and the default page size otherwise.',
      },
      offset: {
        type: ['integer', 'null'],
        minimum: 0,
        description: 'How many items to skip before this page.',
      },
      sort: {
        type: 'string',
        description: 'Ignored. The messages are always newest first.',
      },
    },
    required: ['roomId'],
  },
  get_dm_list: {
    about:
      "List the caller's direct messages\n\nReturns a page of the direct messages that the caller is in, each with its last message.",
    properties: {
      sort: {
        type: 'string',
        description:
          'A JSON-encoded object that maps room fields to 1 (ascending) or -1 (descending), for example `{"_updatedAt":-1}`. The default is `{"name":1}`.',
      },
      count: {
        type: ['integer', 'null'],
        minimum: 0,
        description:
          'How many items to return. Each workspace sets a maximum page size and lowers any larger value to it, so a response can hold fewer items than asked for. When omitted, the workspace default page size is used. Zero returns every item if the workspace allows it, and the default page size otherwise.',
      },
      offset: {
        type: ['integer', 'null'],
        minimum: 0,
        description: 'How many items to skip before this page.',
      },
    },
  },
  get_dm_list_everyone: {
    about:
      'List every direct message in the workspace\n\nReturns a page of all the direct messages in the workspace, each with its last message. The caller needs the `view-room-administration` permission.',
    properties: {
      sort: {
        type: 'string',
        description:
          'A JSON-encoded object that maps room fields to 1 (ascending) or -1 (descending), for example `{"_updatedAt":-1}`. The default is `{"name":1}`.',
      },
      count: {
        type: ['integer', 'null'],
        minimum: 0,
        description:
          'How many items to return. Each workspace sets a maximum page size and lowers any larger value to it, so a response can hold fewer items than asked for. When omitted, the workspace default page size is used. Zero returns every item if the workspace allows it, and the default page size otherwise.',
      },
      offset: {
        type: ['integer', 'null'],
        minimum: 0,
        description: 'How many items to skip before this page.',
      },
    },
  },
  get_dm_members: {
    about:
      "List the members of a direct message\n\nReturns a page of the active members of the direct message identified by `roomId` or by the other user's `username`, each with their subscription to it. The members are sorted by last update, newest first, then by username.",
    properties: {
      roomId: {
        type: 'string',
        description: 'The direct message room id. Send this or `username`.',
      },
      status: {
        type: 'array',
        items: {
          type: 'string',
        },
        description:
          'Keeps only the members with one of these statuses: `online`, `away`, `busy` or `offline`.',
      },
      filter: {
        type: 'string',
        description:
          'Keeps only the members whose user search fields, such as username or name, contain this text. The match ignores case.',
      },
      sort: {
        type: 'string',
        description:
          'A JSON-encoded object. Only its `username` key is used, set to 1 (ascending) or -1 (descending), as a tie-break after the last update time.',
      },
      count: {
        type: ['integer', 'null'],
        minimum: 0,
        description:
          'How many items to return. Each workspace sets a maximum page size and lowers any larger value to it, so a response can hold fewer items than asked for. When omitted, the workspace default page size is used. Zero returns every item if the workspace allows it, and the default page size otherwise.',
      },
      offset: {
        type: ['integer', 'null'],
        minimum: 0,
        description: 'How many items to skip before this page.',
      },
      username: {
        type: 'string',
        description:
          'The username of the other user in the direct message. Send this or `roomId`. If the caller has no direct message with this user yet, the server creates it.',
      },
    },
  },
  get_dm_messages: {
    about:
      "List the messages of a direct message\n\nReturns a page of the messages in the direct message identified by `roomId` or by the other user's `username`, newest first unless `sort` is sent. Use `mentionIds`, `starredIds` and `pinned` to keep only some messages.",
    properties: {
      roomId: {
        type: 'string',
        description: 'The direct message room id. Send this or `username`.',
      },
      mentionIds: {
        type: 'string',
        description:
          'A comma-separated list of user ids. Keeps only the messages that mention one of these users.',
      },
      starredIds: {
        type: 'string',
        description:
          'A comma-separated list of user ids. Keeps only the messages that one of these users starred.',
      },
      pinned: {
        type: 'string',
        description: '`true` keeps only the pinned messages.',
      },
      sort: {
        type: 'string',
        description:
          'A JSON-encoded object that maps message fields to 1 (ascending) or -1 (descending), for example `{"ts":1}`. The default is `{"ts":-1}`, newest first.',
      },
      count: {
        type: ['integer', 'null'],
        minimum: 0,
        description:
          'How many items to return. Each workspace sets a maximum page size and lowers any larger value to it, so a response can hold fewer items than asked for. When omitted, the workspace default page size is used. Zero returns every item if the workspace allows it, and the default page size otherwise.',
      },
      offset: {
        type: ['integer', 'null'],
        minimum: 0,
        description: 'How many items to skip before this page.',
      },
      username: {
        type: 'string',
        description:
          'The username of the other user in the direct message. Send this or `roomId`. If the caller has no direct message with this user yet, the server creates it.',
      },
    },
  },
  get_dm_messages_others: {
    about:
      'List the messages of any direct message\n\nReturns a page of the messages in the direct message given by the `roomId` query parameter, also when the caller is not in it. The messages come newest first unless `sort` is sent. The caller needs the `view-room-administration` permission, and the workspace must enable the direct message history endpoint (`API_Enable_Direct_Message_History_EndPoint`).',
    properties: {
      roomId: {
        type: 'string',
        description: 'The direct message room id.',
      },
      sort: {
        type: 'string',
        description:
          'A JSON-encoded object that maps message fields to 1 (ascending) or -1 (descending), for example `{"ts":1}`. The default is `{"ts":-1}`, newest first.',
      },
      count: {
        type: ['integer', 'null'],
        minimum: 0,
        description:
          'How many items to return. Each workspace sets a maximum page size and lowers any larger value to it, so a response can hold fewer items than asked for. When omitted, the workspace default page size is used. Zero returns every item if the workspace allows it, and the default page size otherwise.',
      },
      offset: {
        type: ['integer', 'null'],
        minimum: 0,
        description: 'How many items to skip before this page.',
      },
    },
    required: ['roomId'],
  },
  get_groups_history: {
    about:
      'Get the message history of a private group\n\nReturns the messages of the private group identified by `roomId` or by `roomName`, newest first. It returns only messages sent before `latest` (default: now) and, when `oldest` is set, after `oldest`, `count` at a time after skipping `offset`. The caller must have access to the group.',
    properties: {
      roomId: {
        type: 'string',
        description:
          'The ID of the private group. Send `roomId` or `roomName`, not both.',
      },
      latest: {
        type: ['string', 'null'],
        description:
          'A date-time string, such as ISO 8601 `2024-01-31T12:00:00.000Z`. Returns only messages sent before it. The default is now.',
      },
      oldest: {
        type: ['string', 'null'],
        description:
          'A date-time string, such as ISO 8601 `2024-01-31T12:00:00.000Z`. Returns only messages sent after it.',
      },
      inclusive: {
        type: ['string', 'null'],
        description:
          '`true` also returns the messages sent exactly at `latest` or `oldest`.',
      },
      unreads: {
        type: ['string', 'null'],
        description:
          '`true` adds `firstUnread` and `unreadNotLoaded` to the response when `oldest` is set. `unreadNotLoaded` counts the messages after `oldest` that are older than this page, and `firstUnread` is the oldest of them.',
      },
      showThreadMessages: {
        type: ['string', 'null'],
        description:
          '`false` leaves out the thread replies that were not sent to the room. The default is `true`.',
      },
      count: {
        type: ['number', 'null'],
        description: 'How many messages to return. The default is 20.',
      },
      offset: {
        type: ['number', 'null'],
        description: 'How many messages to skip before this page.',
      },
      sort: {
        type: ['string', 'null'],
        description: 'Ignored. The messages are always newest first.',
      },
      roomName: {
        type: 'string',
        description:
          'The name of the private group. Send `roomId` or `roomName`, not both.',
      },
    },
  },
  get_me: {
    about:
      "Get the caller's own profile\n\nReturns the profile of the authenticated user, with the verified email address and the avatar URL. It also includes the user preferences merged with the workspace defaults, and the login and two-factor methods that the user set up.",
    properties: {},
  },
  get_rooms_autocomplete_availableForTeams: {
    about:
      'Autocomplete rooms that can join a team\n\nReturns up to 10 rooms that the caller owns and that are not in a team, sorted by name. Discussions and federated rooms are left out. Use it to find rooms that the caller can add to a team.',
    properties: {
      name: {
        type: 'string',
        description:
          'Keeps only the rooms whose name starts with this text, ignoring case. When omitted, no name filter is applied.',
      },
    },
  },
  get_rooms_autocomplete_channelAndPrivate: {
    about:
      "Autocomplete the caller's channels and groups\n\nReturns up to 10 public channels and private groups that the caller is subscribed to, sorted by name. A room matches when its name or display name starts with the given text. Discussions, archived rooms and federated rooms are left out.",
    properties: {
      selector: {
        type: 'string',
        description:
          'A JSON-encoded object with the text to match in `name`, for example `{"name":"gen"}`. A room matches when its name or display name starts with this text, ignoring case.',
      },
    },
    required: ['selector'],
  },
  get_rooms_get: {
    about:
      'List the rooms the caller joined\n\nReturns the rooms the caller is subscribed to in `update`, each with its last message, and an empty `remove`. With an `updatedSince` date, `update` holds only the subscribed rooms changed after that date, and `remove` holds the rooms deleted after it.',
    properties: {
      updatedSince: {
        type: 'string',
        description:
          'A date, for example in ISO 8601 format (`2024-01-31T12:00:00.000Z`). Returns only the rooms changed or deleted after this date. When omitted, returns every subscribed room.',
      },
    },
  },
  get_rooms_getDiscussions: {
    about:
      'List the discussions of a room\n\nReturns a page of the discussions created in the room identified by `roomId` or by `roomName`. The results are sorted by display name unless `sort` is sent. The caller must have access to the room, and the room must not be archived.',
    properties: {
      roomId: {
        type: 'string',
        description:
          'The room id. Send this or `roomName`. When both are sent, `roomId` is used.',
      },
      roomName: {
        type: 'string',
        description:
          'The room name, not its display name. Send this or `roomId`.',
      },
      sort: {
        type: 'string',
        description:
          'A JSON-encoded object that maps room fields to 1 (ascending) or -1 (descending), for example `{"ts":-1}`. The default is `{"fname":1}`, by display name.',
      },
      count: {
        type: ['integer', 'null'],
        minimum: 0,
        description:
          'How many items to return. Each workspace sets a maximum page size and lowers any larger value to it, so a response can hold fewer items than asked for. When omitted, the workspace default page size is used. Zero returns every item if the workspace allows it, and the default page size otherwise.',
      },
      offset: {
        type: ['integer', 'null'],
        minimum: 0,
        description: 'How many items to skip before this page.',
      },
    },
  },
  get_rooms_info: {
    about:
      'Get information about a room\n\nReturns the room identified by `roomId` or by `roomName`. It also returns the team, the parent room of a discussion or team room, and the classification banner when they exist. The caller must have access to the room, or the `view-room-administration` permission for a channel or group.',
    properties: {
      roomId: {
        type: 'string',
        description:
          'The room id. Send this or `roomName`. When both are sent, `roomId` is used.',
      },
      roomName: {
        type: 'string',
        description:
          'The room name, not its display name. Send this or `roomId`.',
      },
    },
  },
  get_rooms_isMember: {
    about:
      'Check whether a user is in a room\n\nReturns whether the user identified by `userId` or by `username` is subscribed to the room `roomId`. The caller must have access to the room.',
    properties: {
      roomId: {
        type: 'string',
        minLength: 1,
      },
      userId: {
        type: 'string',
        minLength: 1,
        description: 'The id of the user to check. Send this or `username`.',
      },
      username: {
        type: 'string',
        minLength: 1,
        description:
          'The username of the user to check. Send this or `userId`.',
      },
    },
    required: ['roomId'],
  },
  get_rooms_membersOrderedByRole: {
    about:
      'List room members ordered by role\n\nReturns a page of the active members of the public channel or private group identified by `roomId` or by `roomName`. Owners come first, then leaders, moderators and the other members. Inside each role, online members come before offline ones, then the order is by name or username.',
    properties: {
      roomId: {
        type: 'string',
      },
      roomName: {
        type: 'string',
      },
      status: {
        type: 'array',
        items: {
          type: 'string',
        },
        description:
          'Keeps only the members with one of these statuses: `online`, `away`, `busy` or `offline`.',
      },
      filter: {
        type: 'string',
        description:
          'Keeps only the members whose user search fields, such as username or name, contain this text. The match ignores case.',
      },
      count: {
        type: ['integer', 'null'],
        minimum: 0,
        description:
          'How many items to return. Each workspace sets a maximum page size and lowers any larger value to it, so a response can hold fewer items than asked for. When omitted, the workspace default page size is used. Zero returns every item if the workspace allows it, and the default page size otherwise.',
      },
      offset: {
        type: ['integer', 'null'],
        minimum: 0,
        description: 'How many items to skip before this page.',
      },
      sort: {
        type: 'string',
        description:
          'A JSON-encoded object that can set `rolePriority` and `username` to 1 (ascending) or -1 (descending), for example `{"username":-1}`. Other fields are ignored.',
      },
    },
  },
  get_rooms_nameExists: {
    about:
      'Check whether a room name is taken\n\nReturns whether a room with this `name` exists. The check uses the room `name`, not its display name, and ignores whether the caller can access the room.',
    properties: {
      roomName: {
        type: 'string',
      },
    },
    required: ['roomName'],
  },
  get_spotlight: {
    about:
      'Search users and rooms by name\n\nReturns the users and the rooms that match `query`. A workspace setting limits the number of users, and the members of the room `rid` come first when it is set. The rooms are up to 5 rooms that the caller has not joined yet, sorted by name.',
    properties: {
      query: {
        type: 'string',
        description:
          'The text to search for. A leading `#` searches only rooms, and a leading `@` searches only users. The match ignores case.',
      },
      usernames: {
        type: ['string', 'null'],
        description:
          'A comma-separated list of usernames to leave out of the user results.',
      },
      type: {
        type: ['string', 'null'],
        description:
          'A JSON-encoded object with the boolean flags `users`, `rooms`, `mentions` and `includeFederatedRooms`, for example `{"users":true,"rooms":false}`. A flag left out counts as false. `mentions` also returns teams that can be mentioned. When `type` is omitted, users and rooms are searched.',
      },
      rid: {
        type: ['string', 'null'],
        description:
          'A room id. When set, the members of this room come first in the user results.',
      },
    },
    required: ['query'],
  },
  get_subscriptions_get: {
    about:
      "List the caller's subscriptions\n\nReturns every subscription of the caller in `update`, one per room the caller is in, and an empty `remove`. With `updatedSince`, `update` holds only the subscriptions changed after that date, and `remove` holds the ids of the subscriptions deleted after it.",
    properties: {
      updatedSince: {
        type: ['string', 'null'],
        description:
          'A date, such as an ISO 8601 date-time. When set, only the changes after this date are returned.',
      },
    },
  },
  get_subscriptions_getOne: {
    about:
      "Get the caller's subscription to a room\n\nReturns the subscription of the caller to the room `roomId`, which holds per-user room state such as unread counts and notification preferences. Returns `subscription: null` when the caller is not in the room.",
    properties: {
      roomId: {
        type: 'string',
      },
    },
    required: ['roomId'],
  },
  get_teams_autocomplete: {
    about:
      'Find teams by the start of their name\n\nGets up to 10 teams whose name or display name starts with the given text, ignoring case. It returns only public teams and teams you are in, sorted by name.',
    properties: {
      name: {
        type: 'string',
        description:
          'Text that the team name or display name starts with. Case is ignored.',
      },
    },
    required: ['name'],
  },
  get_teams_info: {
    about:
      'Get a team\n\nGets the details of one team. Identify the team by teamId or teamName. You must have access to the team main room or have the view-all-teams permission.',
    properties: {
      teamId: {
        type: 'string',
        description: 'Team id. Send teamId or teamName.',
      },
      teamName: {
        type: 'string',
        description: 'Team name. Send teamId or teamName.',
      },
    },
  },
  get_teams_list: {
    about:
      'List the teams you belong to\n\nGets the teams the authenticated user is a member of, one page at a time. Each team includes its number of rooms and members.',
    properties: {
      sort: {
        type: 'string',
        description:
          'A JSON-encoded object that maps team fields to 1 (ascending) or -1 (descending), for example `{"name":1}`. When omitted, the order is not defined.',
      },
      count: {
        type: ['integer', 'null'],
        minimum: 0,
        description:
          'How many items to return. Each workspace sets a maximum page size and lowers any larger value to it, so a response can hold fewer items than asked for. When omitted, the workspace default page size is used. Zero returns every item if the workspace allows it, and the default page size otherwise.',
      },
      offset: {
        type: ['integer', 'null'],
        minimum: 0,
        description: 'How many items to skip before this page.',
      },
    },
  },
  get_teams_listAll: {
    about:
      'List all teams in the workspace\n\nGets every team in the workspace, one page at a time. Each team includes its number of rooms and members. Requires the view-all-teams permission.',
    properties: {
      count: {
        type: ['integer', 'null'],
        minimum: 0,
        description:
          'How many items to return. Each workspace sets a maximum page size and lowers any larger value to it, so a response can hold fewer items than asked for. When omitted, the workspace default page size is used. Zero returns every item if the workspace allows it, and the default page size otherwise.',
      },
      offset: {
        type: ['integer', 'null'],
        minimum: 0,
        description: 'How many items to skip before this page.',
      },
    },
  },
  get_teams_listChildren: {
    about:
      'List the rooms and discussions of a team\n\nGets the rooms and discussions of a team that you can see: public rooms, rooms you are in, and discussions of the team main room. Identify the team by teamId, teamName, or the roomId of its main room. You must be a member of the team. Results come one page at a time, oldest first unless you set sort.',
    properties: {
      teamId: {
        type: 'string',
        description: 'Team id. Send teamId, teamName or roomId.',
      },
      teamName: {
        type: 'string',
        description: 'Team name. Send teamId, teamName or roomId.',
      },
      type: {
        type: 'string',
        enum: ['channels', 'discussions'],
        description:
          'channels returns only rooms. discussions returns only discussions of the team main room. Omit to get both.',
      },
      roomId: {
        type: 'string',
        description:
          'Id of the team main room. Send teamId, teamName or roomId.',
      },
      filter: {
        type: 'string',
        description:
          'Text to find anywhere in the room name or display name. Case is ignored.',
      },
      count: {
        type: ['integer', 'null'],
        minimum: 0,
        description:
          'How many items to return. Each workspace sets a maximum page size and lowers any larger value to it, so a response can hold fewer items than asked for. When omitted, the workspace default page size is used. Zero returns every item if the workspace allows it, and the default page size otherwise.',
      },
      offset: {
        type: ['integer', 'null'],
        minimum: 0,
        description: 'How many items to skip before this page.',
      },
      sort: {
        type: 'string',
        description:
          'JSON object that maps a field name to 1 for ascending or -1 for descending order, for example {"name":1}. By default, the oldest room comes first.',
      },
    },
  },
  get_teams_listRooms: {
    about:
      'List the rooms of a team\n\nGets the rooms of a team, one page at a time, without the team main room. Identify the team by teamId or teamName. With the view-all-team-channels permission you get every room. Otherwise you get the public rooms and the private rooms you are in. For a private team you must be a member or have the view-all-teams permission.',
    properties: {
      teamId: {
        type: 'string',
        description: 'Team id. Send teamId or teamName.',
      },
      teamName: {
        type: 'string',
        description: 'Team name. Send teamId or teamName.',
      },
      filter: {
        type: ['string', 'null'],
        description: 'Text to find anywhere in the room name. Case is ignored.',
      },
      type: {
        type: ['string', 'null'],
        description:
          'Set to "autoJoin" to return only the rooms that new team members join automatically. Other values are ignored.',
      },
      count: {
        type: ['integer', 'null'],
        minimum: 0,
        description:
          'How many items to return. Each workspace sets a maximum page size and lowers any larger value to it, so a response can hold fewer items than asked for. When omitted, the workspace default page size is used. Zero returns every item if the workspace allows it, and the default page size otherwise.',
      },
      offset: {
        type: ['integer', 'null'],
        minimum: 0,
        description: 'How many items to skip before this page.',
      },
      sort: {
        type: ['string', 'null'],
        description: 'Ignored by this endpoint.',
      },
    },
  },
  get_teams_listRoomsOfUser: {
    about:
      "List the team rooms a user is in\n\nGets the public and private rooms of a team that a user is subscribed to, one page at a time. Identify the team by teamId or teamName. You can ask for your own rooms, or for another user's rooms if you have the view-all-team-channels permission in the team. For a private team you must be a member or have the view-all-teams permission.",
    properties: {
      teamId: {
        type: 'string',
        description: 'Team id. Send teamId or teamName.',
      },
      teamName: {
        type: 'string',
        description: 'Team name. Send teamId or teamName.',
      },
      userId: {
        type: 'string',
        description: 'Id of the user whose rooms to list.',
      },
      canUserDelete: {
        type: ['string', 'null'],
        description:
          'Set to "true" to return only the rooms that the user can delete.',
      },
      count: {
        type: ['integer', 'null'],
        minimum: 0,
        description:
          'How many items to return. Each workspace sets a maximum page size and lowers any larger value to it, so a response can hold fewer items than asked for. When omitted, the workspace default page size is used. Zero returns every item if the workspace allows it, and the default page size otherwise.',
      },
      offset: {
        type: ['integer', 'null'],
        minimum: 0,
        description: 'How many items to skip before this page.',
      },
      sort: {
        type: ['string', 'null'],
        description: 'Ignored by this endpoint.',
      },
    },
    required: ['userId'],
  },
  get_teams_members: {
    about:
      'List the members of a team\n\nGets the active members of a team with their roles, one page at a time. Identify the team by teamId or teamName. If you are not a member and do not have the view-all-teams permission, the list is empty. A member whose status is hidden from you shows as offline.',
    properties: {
      teamId: {
        type: 'string',
        description: 'Team id. Send teamId or teamName.',
      },
      teamName: {
        type: 'string',
        description: 'Team name. Send teamId or teamName.',
      },
      status: {
        type: ['array', 'null'],
        items: {
          type: 'string',
        },
        description: 'Statuses to match: online, away, busy or offline.',
      },
      username: {
        type: ['string', 'null'],
        description: 'Text to find anywhere in the username. Case is ignored.',
      },
      name: {
        type: ['string', 'null'],
        description:
          'Text to find anywhere in the display name. Case is ignored.',
      },
      count: {
        type: ['integer', 'null'],
        minimum: 0,
        description:
          'How many items to return. Each workspace sets a maximum page size and lowers any larger value to it, so a response can hold fewer items than asked for. When omitted, the workspace default page size is used. Zero returns every item if the workspace allows it, and the default page size otherwise.',
      },
      offset: {
        type: ['integer', 'null'],
        minimum: 0,
        description: 'How many items to skip before this page.',
      },
      sort: {
        type: ['string', 'null'],
        description: 'Ignored by this endpoint.',
      },
    },
  },
  get_users_autocomplete: {
    about:
      'Find users by name or username\n\nGets a short list of users that match a search term. Users you have direct messages with come first. Without the view-outside-room permission, it returns only users who share a room with you.',
    properties: {
      selector: {
        type: 'string',
        description:
          'JSON-encoded object, for example {"term":"ana","exceptions":["bob"]}. term is the text to search for. exceptions is an optional list of usernames to leave out. conditions is an optional MongoDB filter on user fields that allows only the $and, $ne and $exists operators.',
      },
    },
    required: ['selector'],
  },
  get_users_checkUsernameAvailability: {
    about:
      'Check if a username is available\n\nReturns true in result when the authenticated user can take the username: no other user or team uses it, or it is already their own. Fails when the username is blocked or invalid, or when the user already has a username and username changes are disabled.',
    properties: {
      username: {
        type: 'string',
      },
    },
    required: ['username'],
  },
  get_users_getPreferences: {
    about:
      'Get your user preferences\n\nGets the preferences of the authenticated user, including their language. Fails if the user has no saved settings.',
    properties: {},
  },
  get_users_getPresence: {
    about:
      'Get the presence of a user\n\nGets the presence of a user, identified by userId, username or user. With no parameter, or when the user is you, the response also has your connection status and last login. A user whose status is hidden from you shows as offline.',
    properties: {
      userId: {
        type: 'string',
        description: 'Id of the user. Takes precedence over username and user.',
      },
      username: {
        type: 'string',
        description: 'Username of the user. Case is ignored.',
      },
      user: {
        type: 'string',
        description: 'Same as username.',
      },
    },
  },
  get_users_getStatus: {
    about:
      'Get the status of a user\n\nGets the status of a user, identified by userId, username or user, with its source and expiry date when set. With no parameter, or when the user is you, the response also has your connection status. A user whose status is hidden from you shows as offline.',
    properties: {
      userId: {
        type: 'string',
        description: 'Id of the user. Takes precedence over username and user.',
      },
      username: {
        type: 'string',
        description: 'Username of the user. Case is ignored.',
      },
      user: {
        type: 'string',
        description: 'Same as username.',
      },
    },
  },
  get_users_info: {
    about:
      'Get a user\n\nGets the profile of one user. Identify the user by exactly one of userId, username, importId, email or sipExtension. Lookups by importId or email, and private fields such as emails and roles, need the view-full-other-user-info permission unless the user is you. includeUserRooms works only for yourself or with the view-other-user-channels permission.',
    properties: {
      userId: {
        type: 'string',
        description: 'The user id.',
      },
      includeUserRooms: {
        type: 'string',
        description:
          'Set to "true" to include the rooms the user belongs to in the response.',
      },
      username: {
        type: 'string',
        description: 'The username.',
      },
      importId: {
        type: 'string',
        description: 'The import id.',
      },
      email: {
        type: 'string',
        description: 'The user email address.',
      },
      sipExtension: {
        type: 'string',
        description: 'The SIP extension.',
      },
    },
  },
  get_users_listTeams: {
    about:
      'List the teams a user belongs to\n\nGets the teams a user is a member of, each with an isOwner flag. Without the view-all-teams permission, private teams appear only if you are a member too.',
    properties: {
      userId: {
        type: 'string',
      },
    },
    required: ['userId'],
  },
};
