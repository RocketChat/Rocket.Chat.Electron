// The fields of core's @rocket.chat/core-typings that the copied components read.

export type MessageMention = {
  type?: 'user' | 'team';
  _id: string;
  name?: string;
  username?: string;
  fname?: string;
};

export type IUpload = {
  _id: string;
  path?: string;
  url?: string;
  description?: string;
};
