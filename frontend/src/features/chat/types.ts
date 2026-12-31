export type ChatPerson = {
  id: number;
  name: string;
  employee_id?: string | null;
  designation?: string | null;
  email: string;
  has_avatar?: boolean;
};

export type ChatProfile = ChatPerson & {
  phone?: string | null;
  birthday?: string | null;
  bio?: string | null;
  status_presence?: string | null;
  status_message?: string | null;
  linkedin_url?: string | null;
  github_url?: string | null;
  website_url?: string | null;
  is_friend: boolean;
  conversation_id: number | null;
};

export type ChatUserSearchItem = ChatPerson & {
  conversation_id: number | null;
  request_id: number | null;
  request_status: string | null;
  request_direction: string | null;
  action: "open" | "approve" | "pending" | "request";
};

export type ChatRequestItem = {
  id: number;
  requester: ChatPerson;
  recipient: ChatPerson;
  status: string;
  created_at: string;
  responded_at: string | null;
  direction: "incoming" | "outgoing";
};

export type ChatAttachment = {
  id: number;
  filename: string;
  file_size_bytes: number;
  mime_type: string | null;
  is_image: boolean;
};

export type ChatReactionGroup = {
  emoji: string;
  count: number;
  reacted_by_me: boolean;
  reacted_by_names: string[];
};

export type ChatMessagePreview = {
  id: number;
  sender_name: string;
  body: string | null;
  deleted: boolean;
};

export type ChatMessage = {
  id: number;
  conversation_id?: number | null;
  group_id?: number | null;
  sender_id: number;
  sender_name: string;
  sender_has_avatar: boolean;
  body: string | null;
  reply_to: ChatMessagePreview | null;
  forwarded_from: ChatMessagePreview | null;
  attachments: ChatAttachment[];
  reactions: ChatReactionGroup[];
  is_read_by_other: boolean;
  created_at: string;
  edited_at: string | null;
  deleted_at: string | null;
};

export type ChatConversation = {
  id: number;
  other_user: ChatPerson;
  last_message: string | null;
  last_message_at: string | null;
  unread_count: number;
  is_pinned: boolean;
  is_muted: boolean;
};

export type ChatGroup = {
  id: number;
  name: string;
  created_by: number;
  member_count: number;
  members: ChatPerson[];
  last_message: string | null;
  last_message_at: string | null;
  unread_count: number;
};

export type ChatActivityItem = {
  kind: string;
  title: string;
  body: string | null;
  created_at: string;
  conversation_id?: number | null;
  group_id?: number | null;
  message_id?: number | null;
};

export type ChatSelection =
  | { kind: "direct"; id: number }
  | { kind: "group"; id: number }
  | null;
