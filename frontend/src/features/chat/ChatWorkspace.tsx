import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate, useParams } from "react-router-dom";

import { UserAvatar } from "../../components/ui/avatar";
import { ConfirmDialog } from "../../components/ui/dialog";
import { presenceMeta } from "../../components/ui/presence";
import { toast } from "../../components/ui/toast";
import { api } from "../../lib/api";
import { formatDay } from "../../lib/utils";
import { useAuth } from "../../store/use-auth";
import "./chat.css";
import {
  appleEmojiUrl,
  composerPlainText,
  insertEmojiImage,
  PICKER_EMOJIS,
  QUICK_REACTIONS,
  splitEmoji,
} from "./emoji";
import type {
  ChatActivityItem,
  ChatAttachment,
  ChatConversation,
  ChatGroup,
  ChatMessage,
  ChatPerson,
  ChatProfile,
  ChatRequestItem,
  ChatSelection,
  ChatUserSearchItem,
} from "./types";
import type { PresenceStatus } from "../../store/auth-types";

const SINCE_KEY = "chronos-chat-since";
const CLOSED_KEY = "chronos-chat-closed";

function formatWhen(value: string | null | undefined) {
  if (!value) return "";
  const date = new Date(value);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) {
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }
  return formatDay(date);
}

function dayLabel(value: string) {
  return formatDay(value);
}

function RichText({ text, people }: { text: string; people: ChatPerson[] }) {
  const mention = /@([A-Za-z0-9._ -]+)/g;
  const nodes: ReactNode[] = [];
  let last = 0;
  let match: RegExpExecArray | null;
  const source = text;
  while ((match = mention.exec(source))) {
    if (match.index > last) {
      nodes.push(<EmojiText key={`t-${last}`} text={source.slice(last, match.index)} />);
    }
    const name = match[1].trim();
    const person = people.find((item) => item.name === name);
    nodes.push(
      <span key={`m-${match.index}`} className="font-medium text-[#1d4ed8]" title={person ? `${person.employee_id || ""} ${person.designation || ""} ${person.email}` : name}>
        @{name}
      </span>,
    );
    last = match.index + match[0].length;
  }
  if (last < source.length) nodes.push(<EmojiText key={`t-${last}`} text={source.slice(last)} />);
  return <>{nodes}</>;
}

function EmojiGlyph({ emoji, className = "chat-emoji" }: { emoji: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <span className={className}>{emoji}</span>;
  return (
    <img
      src={appleEmojiUrl(emoji)}
      alt={emoji}
      className={className}
      draggable={false}
      onError={() => setFailed(true)}
    />
  );
}

function EmojiText({ text }: { text: string }) {
  return (
    <>
      {splitEmoji(text).map((part, index) =>
        part.type === "emoji" ? (
          <EmojiGlyph key={index} emoji={part.value} />
        ) : (
          <span key={index}>{part.value}</span>
        ),
      )}
    </>
  );
}

export function ChatWorkspace() {
  const { user, token } = useAuth();
  const navigate = useNavigate();
  const { messageId } = useParams();
  const [conversations, setConversations] = useState<ChatConversation[]>([]);
  const [friends, setFriends] = useState<ChatPerson[]>([]);
  const [profile, setProfile] = useState<ChatProfile | null>(null);
  const [groups, setGroups] = useState<ChatGroup[]>([]);
  const [requests, setRequests] = useState<ChatRequestItem[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [selection, setSelection] = useState<ChatSelection>(null);
  const [query, setQuery] = useState("");
  const [people, setPeople] = useState<ChatUserSearchItem[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [requestsOpen, setRequestsOpen] = useState(false);
  const [friendsOpen, setFriendsOpen] = useState(false);
  const [tab, setTab] = useState<"chat" | "files" | "photos">("chat");
  const [find, setFind] = useState("");
  const [findOpen, setFindOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [sending, setSending] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [mentionPeople, setMentionPeople] = useState<ChatUserSearchItem[]>([]);
  const [forwardFor, setForwardFor] = useState<ChatMessage | null>(null);
  const [forwardTargets, setForwardTargets] = useState<number[]>([]);
  const [editFor, setEditFor] = useState<ChatMessage | null>(null);
  const [editText, setEditText] = useState("");
  const [menuFor, setMenuFor] = useState<number | null>(null);
  const [pickerFor, setPickerFor] = useState<number | null>(null);
  const [groupOpen, setGroupOpen] = useState(false);
  const [groupName, setGroupName] = useState("");
  const [groupMembers, setGroupMembers] = useState<ChatPerson[]>([]);
  const [groupPicked, setGroupPicked] = useState<number[]>([]);
  const [confirm, setConfirm] = useState<"clear" | "delete" | null>(null);
  const [blobUrls, setBlobUrls] = useState<Record<string, string>>({});
  const [viewer, setViewer] = useState<{ urls: string[]; index: number; names: string[] } | null>(null);
  const [zoom, setZoom] = useState(1);
  const editorRef = useRef<HTMLDivElement>(null);
  const searchWrap = useRef<HTMLDivElement>(null);
  const composerWrap = useRef<HTMLDivElement>(null);
  const pollBusy = useRef(false);
  const closedByUser = useRef(localStorage.getItem(CLOSED_KEY) === "1");
  const recording = useRef<{ recorder: MediaRecorder; started: number; chunks: Blob[] } | null>(null);

  const selectedConversation = selection?.kind === "direct" ? conversations.find((item) => item.id === selection.id) : undefined;
  const selectedGroup = selection?.kind === "group" ? groups.find((item) => item.id === selection.id) : undefined;
  const pendingIncoming = requests.filter((item) => item.direction === "incoming" && item.status === "pending").length;
  const canDeleteChat = user?.role !== "intern";
  const visibleFriends = friends.filter((person) => {
    const hay = `${person.name} ${person.employee_id || ""} ${person.designation || ""} ${person.email}`.toLowerCase();
    return !query.trim() || hay.includes(query.trim().toLowerCase());
  });
  const directory = useMemo(() => {
    const map = new Map<number, ChatPerson>();
    conversations.forEach((item) => map.set(item.other_user.id, item.other_user));
    friends.forEach((person) => map.set(person.id, person));
    groups.forEach((group) => group.members.forEach((member) => map.set(member.id, member)));
    people.forEach((person) => map.set(person.id, person));
    return [...map.values()];
  }, [conversations, groups, people]);

  const loadLists = useCallback(async () => {
    const [nextConversations, nextGroups, nextRequests, nextFriends] = await Promise.all([
      api.get<ChatConversation[]>("/chat/conversations"),
      api.get<ChatGroup[]>("/chat/groups"),
      api.get<ChatRequestItem[]>("/chat/requests"),
      api.get<ChatPerson[]>("/chat/friends"),
    ]);
    setConversations(nextConversations);
    setGroups(nextGroups);
    setRequests(nextRequests);
    setFriends(nextFriends);
    return nextConversations;
  }, []);

  const loadThread = useCallback(async (next: ChatSelection) => {
    if (!next) {
      setMessages([]);
      return;
    }
    const path = next.kind === "direct" ? `/chat/conversations/${next.id}/messages` : `/chat/groups/${next.id}/messages`;
    const rows = await api.get<ChatMessage[]>(path);
    setMessages(rows);
    if (next.kind === "direct") {
      await api.post(`/chat/conversations/${next.id}/read`);
    }
  }, []);

  const refresh = useCallback(async () => {
    if (!token || pollBusy.current) return;
    pollBusy.current = true;
    try {
      const nextConversations = await loadLists();
      if (!selection && !closedByUser.current && nextConversations[0]) {
        setSelection({ kind: "direct", id: nextConversations[0].id });
        await loadThread({ kind: "direct", id: nextConversations[0].id });
      } else {
        await loadThread(selection);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to refresh chat");
    } finally {
      pollBusy.current = false;
    }
  }, [loadLists, loadThread, selection, token]);

  useEffect(() => {
    if (!token) return;
    localStorage.setItem(SINCE_KEY, new Date().toISOString());
    void refresh();
    const timer = window.setInterval(() => void refresh(), 8000);
    return () => window.clearInterval(timer);
  }, [refresh, token]);

  useEffect(() => {
    if (!messageId) return;
    void (async () => {
      try {
        const location = await api.get<{ kind: string; conversation_id?: number; group_id?: number }>(
          `/chat/messages/${messageId}/location`,
        );
        if (location.kind === "direct" && location.conversation_id) {
          closedByUser.current = false;
          setSelection({ kind: "direct", id: location.conversation_id });
        } else if (location.group_id) {
          closedByUser.current = false;
          setSelection({ kind: "group", id: location.group_id });
        }
      } catch {
        toast.error("That message is not available");
      }
    })();
  }, [messageId]);

  useEffect(() => {
    if (!token) return;
    void loadThread(selection);
  }, [selection, loadThread, token]);

  useEffect(() => {
    const handle = window.setTimeout(() => {
      if (!query.trim()) {
        setPeople([]);
        return;
      }
      void api
        .get<ChatUserSearchItem[]>(`/chat/users/search?query=${encodeURIComponent(query.trim())}`)
        .then(setPeople)
        .catch(() => setPeople([]));
    }, 220);
    return () => window.clearTimeout(handle);
  }, [query]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setQuery("");
        setSearchOpen(false);
        setRequestsOpen(false);
        setMoreOpen(false);
        setMenuFor(null);
      }
    };
    const onClick = (event: MouseEvent) => {
      if (searchWrap.current && !searchWrap.current.contains(event.target as Node)) {
        setQuery("");
        setSearchOpen(false);
      }
      if (composerWrap.current && !composerWrap.current.contains(event.target as Node)) {
        setEmojiOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onClick);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onClick);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const next: Record<string, string> = {};
    void (async () => {
      for (const message of messages) {
        for (const file of message.attachments) {
          const key = `${selection?.kind}-${file.id}`;
          if (blobUrls[key]) {
            next[key] = blobUrls[key];
            continue;
          }
          try {
            const path =
              selection?.kind === "group"
                ? `/chat/groups/attachments/${file.id}/download`
                : `/chat/attachments/${file.id}/file`;
            const blob = await api.getBlob(path);
            if (cancelled) return;
            next[key] = URL.createObjectURL(blob);
          } catch {
            /* skip missing files */
          }
        }
      }
      if (!cancelled) setBlobUrls((current) => ({ ...current, ...next }));
    })();
    return () => {
      cancelled = true;
    };
  }, [messages, selection]);

  const filteredConversations = conversations.filter((item) => {
    const hay = `${item.other_user.name} ${item.other_user.employee_id || ""} ${item.other_user.designation || ""} ${item.last_message || ""}`.toLowerCase();
    return !query.trim() || hay.includes(query.trim().toLowerCase());
  });

  const visibleMessages = messages.filter((message) => {
    if (tab === "files") return message.attachments.some((file) => !file.is_image);
    if (tab === "photos") return message.attachments.some((file) => file.is_image);
    if (find.trim()) {
      const hay = `${message.body || ""} ${message.attachments.map((file) => file.filename).join(" ")}`.toLowerCase();
      return hay.includes(find.trim().toLowerCase());
    }
    return true;
  });

  async function openDirect(id: number) {
    closedByUser.current = false;
    localStorage.removeItem(CLOSED_KEY);
    setSelection({ kind: "direct", id });
    setTab("chat");
    setReplyTo(null);
  }

  async function openFriend(userId: number) {
    const conversation = conversations.find((item) => item.other_user.id === userId);
    if (conversation) {
      await openDirect(conversation.id);
      return conversation;
    }
    const created = await api.post<ChatConversation>(`/chat/friends/${userId}/open`);
    await loadLists();
    await openDirect(created.id);
    return created;
  }

  async function showProfile(userId: number) {
    try {
      setProfile(await api.get<ChatProfile>(`/chat/users/${userId}`));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to load profile");
    }
  }

  async function send() {
    if (!selection || sending) return;
    const text = editorRef.current ? composerPlainText(editorRef.current).trim() : "";
    if (!text && files.length === 0 && !replyTo) return;
    setSending(true);
    try {
      const form = new FormData();
      if (text) form.append("body", text);
      if (replyTo) form.append("reply_to_message_id", String(replyTo.id));
      files.forEach((file) => form.append("attachments", file));
      const path =
        selection.kind === "direct"
          ? `/chat/conversations/${selection.id}/messages`
          : `/chat/groups/${selection.id}/messages`;
      const created = await api.postForm<ChatMessage>(path, form);
      setMessages((current) => [...current, created]);
      if (editorRef.current) editorRef.current.innerHTML = "";
      setFiles([]);
      setReplyTo(null);
      await loadLists();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to send");
    } finally {
      setSending(false);
    }
  }

  async function downloadFile(file: ChatAttachment) {
    const key = `${selection?.kind}-${file.id}`;
    const url = blobUrls[key];
    if (!url) return;
    const link = document.createElement("a");
    link.href = url;
    link.download = file.filename;
    link.click();
  }

  async function startRecord() {
    const types = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"];
    const mimeType = types.find((type) => MediaRecorder.isTypeSupported(type));
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    const chunks: Blob[] = [];
    recorder.ondataavailable = (event) => {
      if (event.data.size) chunks.push(event.data);
    };
    recorder.start();
    recording.current = { recorder, started: Date.now(), chunks };
  }

  async function stopRecord() {
    const current = recording.current;
    if (!current) return;
    recording.current = null;
    await new Promise<void>((resolve) => {
      current.recorder.onstop = () => resolve();
      current.recorder.stop();
      current.recorder.stream.getTracks().forEach((track) => track.stop());
    });
    const duration = Date.now() - current.started;
    const blob = new Blob(current.chunks, { type: current.recorder.mimeType || "audio/webm" });
    if (duration < 550 || blob.size < 80 || !selection) return;
    const ext = blob.type.includes("mp4") ? "mp4" : "webm";
    const file = new File([blob], `voice-message.${ext}`, { type: blob.type });
    setSending(true);
    try {
      const form = new FormData();
      form.append("body", "Voice message");
      form.append("attachments", file);
      const path =
        selection.kind === "direct"
          ? `/chat/conversations/${selection.id}/messages`
          : `/chat/groups/${selection.id}/messages`;
      const created = await api.postForm<ChatMessage>(path, form);
      setMessages((items) => [...items, created]);
      await loadLists();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to send voice message");
    } finally {
      setSending(false);
    }
  }

  function onEditorInput() {
    const text = editorRef.current ? composerPlainText(editorRef.current) : "";
    const match = text.match(/@([A-Za-z0-9._-]*)$/);
    setMentionQuery(match ? match[1] : null);
  }

  useEffect(() => {
    if (mentionQuery === null) {
      setMentionPeople([]);
      return;
    }
    const local: ChatUserSearchItem[] = directory
      .filter((person) => person.id !== user?.id && person.name.toLowerCase().includes(mentionQuery.toLowerCase()))
      .map((person) => ({
        ...person,
        email: person.email,
        conversation_id: null,
        request_id: null,
        request_status: null,
        request_direction: null,
        action: "open",
      }));
    setMentionPeople(local);
    if (!mentionQuery) return;
    void api
      .get<ChatUserSearchItem[]>(`/chat/users/search?query=${encodeURIComponent(mentionQuery)}`)
      .then((rows) => {
        const merged = [...local];
        rows.forEach((row) => {
          if (!merged.some((item) => item.id === row.id)) merged.push(row);
        });
        setMentionPeople(merged);
      })
      .catch(() => undefined);
  }, [mentionQuery, directory, user?.id]);

  function insertMention(person: ChatPerson) {
    if (!editorRef.current) return;
    const text = composerPlainText(editorRef.current).replace(/@([A-Za-z0-9._-]*)$/, `@${person.name} `);
    editorRef.current.textContent = text;
    setMentionQuery(null);
    editorRef.current.focus();
  }

  async function react(message: ChatMessage, emoji: string) {
    if (!selection) return;
    const path =
      selection.kind === "direct" ? `/chat/messages/${message.id}/reactions` : `/chat/groups/messages/${message.id}/reactions`;
    const updated = await api.post<ChatMessage>(path, { emoji });
    setMessages((current) => current.map((item) => (item.id === updated.id ? updated : item)));
    setPickerFor(null);
  }

  async function removeMessage(message: ChatMessage) {
    if (!selection || !canDeleteChat) return;
    const path = selection.kind === "direct" ? `/chat/messages/${message.id}` : `/chat/groups/messages/${message.id}`;
    const updated = await api.delete<ChatMessage>(path);
    setMessages((current) => current.map((item) => (item.id === updated.id ? updated : item)));
    setMenuFor(null);
  }

  async function saveEdit() {
    if (!editFor || !selection) return;
    const path = selection.kind === "direct" ? `/chat/messages/${editFor.id}` : `/chat/groups/messages/${editFor.id}`;
    const updated = await api.patch<ChatMessage>(path, { body: editText });
    setMessages((current) => current.map((item) => (item.id === updated.id ? updated : item)));
    setEditFor(null);
  }

  async function runForward() {
    if (!forwardFor || !selection) return;
    for (const target of forwardTargets) {
      if (selection.kind === "direct") {
        await api.post(`/chat/messages/${forwardFor.id}/forward`, { target_conversation_id: target });
      } else {
        await api.post(`/chat/groups/messages/${forwardFor.id}/forward`, { target_group_id: target });
      }
    }
    setForwardFor(null);
    setForwardTargets([]);
    await loadLists();
    toast.success("Message forwarded");
  }

  async function handleSearchAction(person: ChatUserSearchItem) {
    try {
      if (person.action === "open") {
        await openFriend(person.id);
      } else if (person.action === "request") {
        await api.post("/chat/requests", { recipient_id: person.id });
        toast.success("Request sent");
      } else if (person.action === "approve" && person.request_id) {
        await api.patch(`/chat/requests/${person.request_id}`, { action: "approve" });
        const next = await loadLists();
        const created = next.find((item) => item.other_user.id === person.id);
        if (created) await openDirect(created.id);
      }
      setQuery("");
      setSearchOpen(false);
      await loadLists();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to update request");
    }
  }

  const imageItems = messages.flatMap((message) =>
    message.attachments
      .filter((file) => file.is_image)
      .map((file) => ({ file, url: blobUrls[`${selection?.kind}-${file.id}`], name: file.filename })),
  );

  return (
    <div className="chat-page">
      <div className="chat-search" ref={searchWrap}>
        <input
          value={query}
          placeholder="Search chats, people, messages"
          onChange={(event) => {
            setQuery(event.target.value);
            setSearchOpen(true);
          }}
          onFocus={() => setSearchOpen(true)}
        />
        <div className="chat-search-actions">
          <button type="button" className="chat-request-btn" aria-label="Friends" onClick={() => setFriendsOpen(true)}>
            <i className="pi pi-users" />
          </button>
          <button type="button" className="chat-request-btn" aria-label="Requests and approvals" onClick={() => setRequestsOpen(true)}>
            <i className="pi pi-inbox" />
            {pendingIncoming ? <span className="chat-badge">{pendingIncoming}</span> : null}
          </button>
        </div>
        {searchOpen && query.trim() ? (
          <div className="chat-search-pop">
            {people.map((person) => (
              <div key={person.id} className="flex w-full items-center gap-3 px-3 py-2 hover:bg-gray-50">
                <button type="button" className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => void showProfile(person.id)}>
                  <UserAvatar name={person.name} userId={person.id} hasAvatar={person.has_avatar} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium">{person.name}</span>
                    <span className="block truncate text-xs text-gray-500">{person.employee_id || person.designation || person.email}</span>
                  </span>
                </button>
                <button type="button" className="text-xs font-medium text-[#1d4ed8]" onClick={() => void handleSearchAction(person)}>
                  {person.action === "open" ? "Open" : person.action === "approve" ? "Approve" : person.action === "pending" ? "Pending" : "Request"}
                </button>
              </div>
            ))}
            {people.length === 0 ? <p className="px-3 py-3 text-sm text-gray-500">No people found</p> : null}
          </div>
        ) : null}
      </div>

      <div className="chat-grid">
        <aside className={`chat-list ${selection ? "hidden-mobile" : ""}`}>
          <div className="flex items-center justify-between px-3 py-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Recent Chats</p>
            <button
              type="button"
              className="rounded px-2 py-1 text-sm hover:bg-gray-100"
              onClick={() => {
                void api.get<ChatPerson[]>("/chat/groups/eligible-members").then((rows) => {
                  setGroupMembers(rows);
                  setGroupPicked([]);
                  setGroupName("");
                  setGroupOpen(true);
                });
              }}
            >
              +
            </button>
          </div>
          {filteredConversations.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => void openDirect(item.id)}
              className={`flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-gray-50 ${selection?.kind === "direct" && selection.id === item.id ? "bg-blue-50" : ""}`}
            >
              <span
                onClick={(event) => {
                  event.stopPropagation();
                  void showProfile(item.other_user.id);
                }}
              >
                <UserAvatar name={item.other_user.name} userId={item.other_user.id} hasAvatar={item.other_user.has_avatar} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1">
                  <span className="truncate text-[13px] font-medium">{item.other_user.name}</span>
                  {item.is_pinned ? <i className="pi pi-bookmark text-[10px] text-gray-400" /> : null}
                  {item.is_muted ? <i className="pi pi-volume-off text-[10px] text-gray-400" /> : null}
                </span>
                <span className="block truncate text-xs text-gray-500">{item.last_message || item.other_user.employee_id || "No messages yet"}</span>
              </span>
              <span className="text-[11px] text-gray-400">{formatWhen(item.last_message_at)}</span>
              {item.unread_count ? <span className="chat-badge static">{item.unread_count}</span> : null}
            </button>
          ))}
          <p className="px-3 pb-1 pt-3 text-xs font-semibold uppercase tracking-wide text-gray-500">Groups</p>
          {groups.map((group) => (
            <button
              key={group.id}
              type="button"
              onClick={() => {
                closedByUser.current = false;
                setSelection({ kind: "group", id: group.id });
                setTab("chat");
              }}
              className={`flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-gray-50 ${selection?.kind === "group" && selection.id === group.id ? "bg-blue-50" : ""}`}
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-200 text-xs font-semibold">{group.name.slice(0, 2).toUpperCase()}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-medium">{group.name}</span>
                <span className="block truncate text-xs text-gray-500">{group.member_count} members</span>
              </span>
              <span className="text-[11px] text-gray-400">{formatWhen(group.last_message_at)}</span>
            </button>
          ))}
        </aside>

        <section className="chat-thread">
          {selection && (selectedConversation || selectedGroup) ? (
            <>
              <header className="flex items-center gap-3 border-b border-gray-200 bg-white px-4 py-2">
                <button type="button" className="md:hidden" onClick={() => setSelection(null)}>
                  <i className="pi pi-arrow-left" />
                </button>
                {selectedConversation ? (
                  <button type="button" onClick={() => void showProfile(selectedConversation.other_user.id)}>
                    <UserAvatar name={selectedConversation.other_user.name} userId={selectedConversation.other_user.id} hasAvatar={selectedConversation.other_user.has_avatar} />
                  </button>
                ) : null}
                <button
                  type="button"
                  className="min-w-0 flex-1 text-left"
                  onClick={() => selectedConversation && void showProfile(selectedConversation.other_user.id)}
                >
                  <p className="truncate text-sm font-semibold">{selectedConversation?.other_user.name || selectedGroup?.name}</p>
                  <p className="truncate text-xs text-gray-500">
                    {selectedConversation?.other_user.designation || (selectedGroup ? `${selectedGroup.member_count} members` : "")}
                  </p>
                </button>
                {(["chat", "files", "photos"] as const).map((item) => (
                  <button key={item} type="button" className={`text-xs capitalize ${tab === item ? "font-semibold text-[#1d4ed8]" : "text-gray-500"}`} onClick={() => setTab(item)}>
                    {item}
                  </button>
                ))}
                <button type="button" className="text-xs text-gray-500" onClick={() => setFindOpen((value) => !value)}>
                  Find in chat
                </button>
                {selectedConversation ? (
                  <div className="relative">
                    <button type="button" onClick={() => setMoreOpen((value) => !value)} aria-label="More">
                      <i className="pi pi-ellipsis-v" />
                    </button>
                    {moreOpen ? (
                      <div className="absolute right-0 z-10 mt-1 w-40 rounded border bg-white py-1 text-sm shadow">
                        <button type="button" className="block w-full px-3 py-1.5 text-left hover:bg-gray-50" onClick={() => void api.patch(`/chat/conversations/${selectedConversation.id}/preferences`, { is_pinned: !selectedConversation.is_pinned }).then(loadLists)}>
                          {selectedConversation.is_pinned ? "Unpin" : "Pin"}
                        </button>
                        <button type="button" className="block w-full px-3 py-1.5 text-left hover:bg-gray-50" onClick={() => void api.patch(`/chat/conversations/${selectedConversation.id}/preferences`, { is_muted: !selectedConversation.is_muted }).then(loadLists)}>
                          {selectedConversation.is_muted ? "Unmute" : "Mute"}
                        </button>
                        {canDeleteChat ? (
                        <button type="button" className="block w-full px-3 py-1.5 text-left hover:bg-gray-50" onClick={() => setConfirm("delete")}>
                          Delete
                        </button>
                        ) : null}
                        <button type="button" className="block w-full px-3 py-1.5 text-left hover:bg-gray-50" onClick={() => { setTab("files"); setMoreOpen(false); }}>
                          Files
                        </button>
                        <button type="button" className="block w-full px-3 py-1.5 text-left hover:bg-gray-50" onClick={() => { setTab("photos"); setMoreOpen(false); }}>
                          Photos
                        </button>
                        {canDeleteChat ? (
                        <button type="button" className="block w-full px-3 py-1.5 text-left hover:bg-gray-50" onClick={() => setConfirm("clear")}>
                          Clear chat
                        </button>
                        ) : null}
                        <button
                          type="button"
                          className="block w-full px-3 py-1.5 text-left hover:bg-gray-50"
                          onClick={() => {
                            closedByUser.current = true;
                            localStorage.setItem(CLOSED_KEY, "1");
                            setSelection(null);
                            setMoreOpen(false);
                          }}
                        >
                          Close chat
                        </button>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </header>
              {findOpen ? (
                <div className="border-b bg-white px-4 py-2">
                  <input className="w-full rounded border px-2 py-1 text-sm" value={find} onChange={(event) => setFind(event.target.value)} placeholder="Find in chat" />
                </div>
              ) : null}
              <div className="chat-messages">
                {visibleMessages.map((message, index) => {
                  const prev = visibleMessages[index - 1];
                  const showDay = !prev || new Date(prev.created_at).toDateString() !== new Date(message.created_at).toDateString();
                  const mine = message.sender_id === user?.id;
                  return (
                    <div key={message.id}>
                      {showDay ? <div className="chat-day">{dayLabel(message.created_at)}</div> : null}
                      <div className={`chat-row mb-3 flex gap-2 ${mine ? "justify-end" : ""}`}>
                        {!mine ? <UserAvatar name={message.sender_name} userId={message.sender_id} hasAvatar={message.sender_has_avatar} /> : null}
                        <div className={`chat-bubble-wrap ${mine ? "mine" : "theirs"}`}>
                        <div className="chat-bubble-stack">
                        <div className={`chat-bubble ${mine ? "mine" : "theirs"}`}>
                          {!mine ? <p className="mb-1 text-[11px] font-medium text-gray-500">{message.sender_name}</p> : null}
                          {message.forwarded_from ? (
                            <p className="mb-1 text-[11px] text-gray-500">Forwarded from {message.forwarded_from.sender_name}</p>
                          ) : null}
                          {message.reply_to ? (
                            <p className="mb-1 rounded bg-black/5 px-2 py-1 text-[12px] text-gray-600">
                              {message.reply_to.deleted ? "This message has been deleted" : message.reply_to.body || message.reply_to.sender_name}
                            </p>
                          ) : null}
                          {message.deleted_at ? (
                            <p className="italic text-gray-500">This message has been deleted</p>
                          ) : (
                            <>
                              {message.body ? <RichText text={message.body} people={directory} /> : null}
                              {message.attachments.map((file) => {
                                const url = blobUrls[`${selection.kind}-${file.id}`];
                                if (file.is_image && url) {
                                  return (
                                    <button
                                      key={file.id}
                                      type="button"
                                      className="mt-2 block"
                                      onClick={() => {
                                        const urls = imageItems.map((item) => item.url).filter(Boolean) as string[];
                                        const names = imageItems.map((item) => item.name);
                                        setViewer({ urls, index: Math.max(0, urls.indexOf(url)), names });
                                        setZoom(1);
                                      }}
                                    >
                                      <img src={url} alt={file.filename} className="max-h-48 rounded" />
                                    </button>
                                  );
                                }
                                return (
                                  <div key={file.id} className="mt-2 flex items-center gap-2 rounded border bg-white px-2 py-1 text-xs">
                                    <i className="pi pi-file" />
                                    <span className="min-w-0 flex-1 truncate">{file.filename}</span>
                                    <button type="button" onClick={() => void downloadFile(file)}>Download</button>
                                  </div>
                                );
                              })}
                            </>
                          )}
                          <p className="mt-1 text-right text-[10px] text-gray-400">
                            {formatWhen(message.created_at)}
                            {message.edited_at ? " · edited" : ""}
                            {mine && !selectedGroup ? (message.is_read_by_other ? " · Read" : " · Sent") : ""}
                          </p>
                          {pickerFor === message.id ? (
                            <div className="chat-emoji-pop" style={{ position: "relative", left: 0, bottom: "auto", marginTop: 8 }}>
                              <p className="chat-emoji-pop-title">React</p>
                              <div className="chat-emoji-grid">
                                {PICKER_EMOJIS.map((emoji) => (
                                  <button key={emoji} type="button" onClick={() => void react(message, emoji)}>
                                    <EmojiGlyph emoji={emoji} />
                                  </button>
                                ))}
                              </div>
                            </div>
                          ) : null}
                          {menuFor === message.id ? (
                            <div className="mt-1 rounded border bg-white py-1 text-xs shadow">
                              <button type="button" className="block w-full px-2 py-1 text-left" onClick={() => { setReplyTo(message); setMenuFor(null); }}>Reply</button>
                              <button type="button" className="block w-full px-2 py-1 text-left" onClick={() => { setForwardFor(message); setForwardTargets([]); setMenuFor(null); }}>Forward</button>
                              <button
                                type="button"
                                className="block w-full px-2 py-1 text-left"
                                onClick={() => {
                                  void navigator.clipboard.writeText(`${window.location.origin}/chat/message/${message.id}`);
                                  setMenuFor(null);
                                }}
                              >
                                Copy link
                              </button>
                              {mine && canDeleteChat ? <button type="button" className="block w-full px-2 py-1 text-left" onClick={() => void removeMessage(message)}>Delete</button> : null}
                              <button type="button" className="block w-full px-2 py-1 text-left text-gray-400" onClick={() => setMenuFor(null)}>Pin for everyone</button>
                              <button type="button" className="block w-full px-2 py-1 text-left text-gray-400" onClick={() => setMenuFor(null)}>Mark as unread</button>
                              <button type="button" className="block w-full px-2 py-1 text-left text-gray-400" onClick={() => setMenuFor(null)}>Translation</button>
                            </div>
                          ) : null}
                        </div>
                          {message.reactions.length ? (
                            <div className="chat-reactions">
                              {message.reactions.map((reaction) => (
                                <button
                                  key={reaction.emoji}
                                  type="button"
                                  className="chat-reaction"
                                  title={reaction.reacted_by_names.join(", ")}
                                  onClick={() => void react(message, reaction.emoji)}
                                >
                                  <EmojiGlyph emoji={reaction.emoji} /> {reaction.count}
                                </button>
                              ))}
                            </div>
                          ) : null}
                        </div>
                          {!message.deleted_at ? (
                            <div className="chat-hover" data-open={pickerFor === message.id || menuFor === message.id ? "true" : "false"}>
                              <button type="button" title="Reply" aria-label="Reply" onClick={() => setReplyTo(message)}>
                                <i className="pi pi-reply" />
                              </button>
                              {QUICK_REACTIONS.map((emoji) => (
                                <button key={emoji} type="button" title={emoji} onClick={() => void react(message, emoji)}>
                                  <EmojiGlyph emoji={emoji} />
                                </button>
                              ))}
                              <button type="button" title="More emoji" aria-label="More emoji" onClick={() => setPickerFor(pickerFor === message.id ? null : message.id)}>
                                <i className="pi pi-face-smile" />
                              </button>
                              {mine ? (
                                <>
                                  <button type="button" title="Edit" aria-label="Edit" onClick={() => { setEditFor(message); setEditText(message.body || ""); }}>
                                    <i className="pi pi-pencil" />
                                  </button>
                                  {canDeleteChat ? (
                                  <button type="button" title="Delete" aria-label="Delete" onClick={() => void removeMessage(message)}>
                                    <i className="pi pi-trash" />
                                  </button>
                                  ) : null}
                                </>
                              ) : null}
                              <button type="button" title="More" aria-label="More" onClick={() => setMenuFor(menuFor === message.id ? null : message.id)}>
                                <i className="pi pi-ellipsis-h" />
                              </button>
                            </div>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="chat-composer" ref={composerWrap}>
                {replyTo ? (
                  <div className="mb-2 flex items-center justify-between rounded-md bg-gray-50 px-2.5 py-1.5 text-xs text-gray-600">
                    <span>Replying to {replyTo.sender_name}: {replyTo.body || "Attachment"}</span>
                    <button type="button" className="text-gray-400 hover:text-gray-700" onClick={() => setReplyTo(null)} aria-label="Cancel reply">×</button>
                  </div>
                ) : null}
                {files.length ? (
                  <div className="mb-2 flex flex-wrap gap-1">
                    {files.map((file, index) => (
                      <span key={`${file.name}-${index}`} className="rounded-full bg-gray-100 px-2 py-0.5 text-xs">
                        {file.name}
                        <button type="button" className="ml-1" onClick={() => setFiles((current) => current.filter((_, item) => item !== index))}>×</button>
                      </span>
                    ))}
                  </div>
                ) : null}
                {mentionPeople.length && mentionQuery !== null ? (
                  <div className="mb-2 max-h-32 overflow-auto rounded-md border bg-white shadow-sm">
                    {mentionPeople.map((person) => (
                      <button key={person.id} type="button" className="block w-full px-2 py-1 text-left text-sm hover:bg-gray-50" onClick={() => insertMention(person)}>
                        {person.name}
                      </button>
                    ))}
                  </div>
                ) : null}
                <div className="chat-composer-box">
                  {emojiOpen ? (
                    <div className="chat-emoji-pop">
                      <p className="chat-emoji-pop-title">Emoji</p>
                      <div className="chat-emoji-grid">
                        {PICKER_EMOJIS.map((emoji) => (
                          <button
                            key={emoji}
                            type="button"
                            onClick={() => {
                              if (editorRef.current) insertEmojiImage(editorRef.current, emoji);
                              editorRef.current?.focus();
                            }}
                          >
                            <EmojiGlyph emoji={emoji} />
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : null}
                  <div
                    ref={editorRef}
                    className="chat-editor"
                    contentEditable
                    data-placeholder="Write a message"
                    onInput={onEditorInput}
                    suppressContentEditableWarning
                  />
                  <div className="chat-toolbar">
                    <button
                      type="button"
                      className="chat-tool"
                      aria-label="Emoji"
                      aria-pressed={emojiOpen}
                      title="Emoji"
                      onClick={() => setEmojiOpen((value) => !value)}
                    >
                      <i className="pi pi-face-smile" />
                    </button>
                    <label className="chat-tool" aria-label="Image" title="Image">
                      <i className="pi pi-image" />
                      <input type="file" accept="image/*" multiple hidden onChange={(event) => setFiles((current) => [...current, ...Array.from(event.target.files || [])])} />
                    </label>
                    <label className="chat-tool" aria-label="Attachment" title="Attachment">
                      <i className="pi pi-paperclip" />
                      <input type="file" multiple hidden onChange={(event) => setFiles((current) => [...current, ...Array.from(event.target.files || [])])} />
                    </label>
                    <button
                      type="button"
                      className="chat-tool"
                      aria-label="Hold to record"
                      title="Hold to record"
                      onMouseDown={() => void startRecord().catch(() => toast.error("Microphone unavailable"))}
                      onMouseUp={() => void stopRecord()}
                      onMouseLeave={() => recording.current && void stopRecord()}
                    >
                      <i className="pi pi-microphone" />
                    </button>
                    <button type="button" className="chat-send" disabled={sending} onClick={() => void send()}>
                      Send
                    </button>
                  </div>
                </div>
              </div>
            </>
          ) : (
            <div className="flex flex-1 items-center justify-center text-sm text-gray-500">Select a chat to start messaging</div>
          )}
        </section>
      </div>

      {friendsOpen ? (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/30" onClick={() => setFriendsOpen(false)}>
          <div className="w-[min(440px,calc(100vw-2rem))] rounded-lg bg-white p-4 shadow-xl" onClick={(event) => event.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold">Friends</h2>
              <button type="button" onClick={() => setFriendsOpen(false)} aria-label="Close friends">×</button>
            </div>
            <div className="max-h-80 overflow-auto">
              {visibleFriends.map((person) => (
                <button
                  key={person.id}
                  type="button"
                  onClick={() => {
                    setFriendsOpen(false);
                    void showProfile(person.id);
                  }}
                  className="flex w-full items-center gap-2 rounded px-2 py-2 text-left hover:bg-gray-50"
                >
                  <UserAvatar name={person.name} userId={person.id} hasAvatar={person.has_avatar} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium">{person.name}</span>
                    <span className="block truncate text-xs text-gray-500">{person.designation || person.employee_id || person.email}</span>
                  </span>
                </button>
              ))}
              {visibleFriends.length === 0 ? <p className="text-sm text-gray-500">No friends yet.</p> : null}
            </div>
          </div>
        </div>
      ) : null}

      {requestsOpen ? (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/30" onClick={() => setRequestsOpen(false)}>
          <div className="w-[min(440px,calc(100vw-2rem))] rounded-lg bg-white p-4 shadow-xl" onClick={(event) => event.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold">Requests & approvals</h2>
              <button type="button" onClick={() => setRequestsOpen(false)}>×</button>
            </div>
            {requests.filter((item) => item.status === "pending").map((item) => (
              <div key={item.id} className="mb-2 flex items-center gap-2 rounded border px-2 py-2">
                <UserAvatar
                  name={item.direction === "incoming" ? item.requester.name : item.recipient.name}
                  userId={item.direction === "incoming" ? item.requester.id : item.recipient.id}
                  hasAvatar={item.direction === "incoming" ? item.requester.has_avatar : item.recipient.has_avatar}
                />
                <span className="min-w-0 flex-1 truncate text-sm">
                  {item.direction === "incoming" ? item.requester.name : item.recipient.name}
                </span>
                {item.direction === "incoming" ? (
                  <>
                    <button type="button" className="text-xs text-[#1d4ed8]" onClick={() => void api.patch(`/chat/requests/${item.id}`, { action: "approve" }).then(loadLists)}>Approve</button>
                    <button type="button" className="text-xs text-red-600" onClick={() => void api.patch(`/chat/requests/${item.id}`, { action: "reject" }).then(loadLists)}>Reject</button>
                  </>
                ) : (
                  <button type="button" className="text-xs" onClick={() => void api.patch(`/chat/requests/${item.id}`, { action: "cancel" }).then(loadLists)}>Cancel request</button>
                )}
              </div>
            ))}
            {requests.every((item) => item.status !== "pending") ? <p className="text-sm text-gray-500">No pending requests</p> : null}
          </div>
        </div>
      ) : null}

      {groupOpen ? (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/30" onClick={() => setGroupOpen(false)}>
          <div className="w-[min(440px,calc(100vw-2rem))] rounded-lg bg-white p-4 shadow-xl" onClick={(event) => event.stopPropagation()}>
            <h2 className="mb-3 text-sm font-semibold">New group</h2>
            <input className="mb-3 w-full rounded border px-2 py-1 text-sm" value={groupName} onChange={(event) => setGroupName(event.target.value)} placeholder="Group name" />
            <div className="mb-3 max-h-56 overflow-auto">
              {groupMembers.length === 0 ? (
                <p className="text-sm text-gray-500">Start a 1:1 chat first. You can add those people, plus members of groups you already belong to.</p>
              ) : null}
              {groupMembers.map((person) => (
                <label key={person.id} className="flex items-center gap-2 py-1 text-sm">
                  <input
                    type="checkbox"
                    checked={groupPicked.includes(person.id)}
                    onChange={(event) =>
                      setGroupPicked((current) => (event.target.checked ? [...current, person.id] : current.filter((id) => id !== person.id)))
                    }
                  />
                  {person.name}
                </label>
              ))}
            </div>
            <button
              type="button"
              className="rounded bg-[#2563eb] px-3 py-1 text-sm text-white"
              onClick={() =>
                void api
                  .post<ChatGroup>("/chat/groups", { name: groupName, member_ids: groupPicked })
                  .then((group) => {
                    setGroupOpen(false);
                    setSelection({ kind: "group", id: group.id });
                    return loadLists();
                  })
                  .catch((error: Error) => toast.error(error.message))
              }
            >
              Create
            </button>
          </div>
        </div>
      ) : null}

      {forwardFor ? (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/30" onClick={() => setForwardFor(null)}>
          <div className="w-[min(440px,calc(100vw-2rem))] rounded-lg bg-white p-4 shadow-xl" onClick={(event) => event.stopPropagation()}>
            <h2 className="mb-3 text-sm font-semibold">Forward</h2>
            {(selection?.kind === "group" ? groups : conversations).map((item) => {
              const id = item.id;
              const label = "other_user" in item ? item.other_user.name : item.name;
              if (selection && id === selection.id) return null;
              return (
                <label key={id} className="flex items-center gap-2 py-1 text-sm">
                  <input
                    type="checkbox"
                    checked={forwardTargets.includes(id)}
                    onChange={(event) =>
                      setForwardTargets((current) => (event.target.checked ? [...current, id] : current.filter((value) => value !== id)))
                    }
                  />
                  {label}
                </label>
              );
            })}
            <button type="button" className="mt-3 rounded bg-[#2563eb] px-3 py-1 text-sm text-white" onClick={() => void runForward()}>
              Forward
            </button>
          </div>
        </div>
      ) : null}

      {editFor ? (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/30" onClick={() => setEditFor(null)}>
          <div className="w-[min(440px,calc(100vw-2rem))] rounded-lg bg-white p-4 shadow-xl" onClick={(event) => event.stopPropagation()}>
            <h2 className="mb-3 text-sm font-semibold">Edit message</h2>
            <textarea className="mb-3 w-full rounded border p-2 text-sm" value={editText} onChange={(event) => setEditText(event.target.value)} />
            <button type="button" className="rounded bg-[#2563eb] px-3 py-1 text-sm text-white" onClick={() => void saveEdit()}>
              Save
            </button>
          </div>
        </div>
      ) : null}

      {viewer ? (
        <div className="chat-viewer" onClick={() => setViewer(null)}>
          <button type="button" className="absolute left-4 text-white" onClick={(event) => { event.stopPropagation(); setViewer({ ...viewer, index: Math.max(0, viewer.index - 1) }); }}>‹</button>
          <img src={viewer.urls[viewer.index]} alt={viewer.names[viewer.index]} style={{ transform: `scale(${zoom})` }} onClick={(event) => event.stopPropagation()} />
          <button type="button" className="absolute right-4 text-white" onClick={(event) => { event.stopPropagation(); setViewer({ ...viewer, index: Math.min(viewer.urls.length - 1, viewer.index + 1) }); }}>›</button>
          <div className="absolute bottom-6 flex gap-2" onClick={(event) => event.stopPropagation()}>
            <button type="button" className="rounded bg-white px-2 py-1 text-sm" onClick={() => setZoom((value) => Math.max(0.5, value - 0.25))}>-</button>
            <button type="button" className="rounded bg-white px-2 py-1 text-sm" onClick={() => setZoom((value) => Math.min(3, value + 0.25))}>+</button>
            <a className="rounded bg-white px-2 py-1 text-sm" href={viewer.urls[viewer.index]} download={viewer.names[viewer.index]}>Download</a>
          </div>
        </div>
      ) : null}

      {profile ? (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/30" onClick={() => setProfile(null)}>
          <div className="w-[min(420px,calc(100vw-2rem))] rounded-lg bg-white p-5 shadow-xl" onClick={(event) => event.stopPropagation()}>
            <div className="flex items-start gap-3">
              <UserAvatar name={profile.name} userId={profile.id} hasAvatar={profile.has_avatar} size="lg" enlargeable />
              <div className="min-w-0 flex-1">
                <h2 className="truncate text-base font-semibold text-gray-900">{profile.name}</h2>
                <p className="truncate text-sm text-gray-500">{profile.designation || "Team member"}</p>
                <p className="mt-1 flex items-center gap-1.5 text-xs text-gray-600">
                  <span className={`h-2 w-2 rounded-full ${presenceMeta(profile.status_presence as PresenceStatus | null).dotClass}`} />
                  {presenceMeta(profile.status_presence as PresenceStatus | null).label}
                  {profile.status_message?.trim() ? ` · ${profile.status_message}` : ""}
                </p>
              </div>
              <button type="button" className="text-gray-400 hover:text-gray-700" onClick={() => setProfile(null)} aria-label="Close profile">×</button>
            </div>
            <dl className="mt-4 space-y-2 text-sm">
              {profile.employee_id ? (
                <div className="flex justify-between gap-3"><dt className="text-gray-500">Employee ID</dt><dd>{profile.employee_id}</dd></div>
              ) : null}
              <div className="flex justify-between gap-3"><dt className="text-gray-500">Email</dt><dd className="truncate">{profile.email}</dd></div>
              {profile.phone ? (
                <div className="flex justify-between gap-3"><dt className="text-gray-500">Phone</dt><dd>{profile.phone}</dd></div>
              ) : null}
              {profile.birthday ? (
                <div className="flex justify-between gap-3"><dt className="text-gray-500">Birthday</dt><dd>{formatDay(profile.birthday)}</dd></div>
              ) : null}
              {profile.bio ? <p className="rounded-md bg-gray-50 px-3 py-2 text-gray-600">{profile.bio}</p> : null}
            </dl>
            <div className="mt-3 flex flex-wrap gap-3 text-xs">
              {profile.linkedin_url ? <a className="text-[#1d4ed8]" href={profile.linkedin_url} target="_blank" rel="noreferrer">LinkedIn</a> : null}
              {profile.github_url ? <a className="text-[#1d4ed8]" href={profile.github_url} target="_blank" rel="noreferrer">GitHub</a> : null}
              {profile.website_url ? <a className="text-[#1d4ed8]" href={profile.website_url} target="_blank" rel="noreferrer">Website</a> : null}
            </div>
            {profile.is_friend ? (
              <button
                type="button"
                className="mt-4 rounded bg-[#2563eb] px-3 py-1.5 text-sm text-white"
                onClick={() => {
                  const userId = profile.id;
                  setProfile(null);
                  void openFriend(userId).catch((error: Error) => toast.error(error.message));
                }}
              >
                Open chat
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      <ConfirmDialog
        open={confirm !== null}
        title={confirm === "clear" ? "Clear chat" : "Delete conversation"}
        confirmLabel={confirm === "clear" ? "Clear" : "Delete"}
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          if (!selectedConversation) return;
          const path = confirm === "clear" ? `/chat/conversations/${selectedConversation.id}/messages` : `/chat/conversations/${selectedConversation.id}`;
          void api.delete(path).then(async () => {
            setConfirm(null);
            setMoreOpen(false);
            if (confirm === "delete") setSelection(null);
            await refresh();
          });
        }}
      >
        {confirm === "clear" ? "This removes every message in the chat." : "This deletes the conversation and its messages."}
      </ConfirmDialog>
    </div>
  );
}

export function ChatHeaderActions() {
  const navigate = useNavigate();
  const { token } = useAuth();
  const [count, setCount] = useState(0);
  const [activity, setActivity] = useState<ChatActivityItem[]>([]);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!token) return;
    let timer = 0;
    let cancelled = false;
    const tick = async () => {
      try {
        const since = localStorage.getItem(SINCE_KEY);
        const result = await api.get<{ count: number }>(`/chat/notifications/count${since ? `?since=${encodeURIComponent(since)}` : ""}`);
        if (!cancelled) setCount(result.count);
        timer = window.setTimeout(() => void tick(), 15000);
      } catch {
        timer = window.setTimeout(() => void tick(), 19000);
      }
    };
    void tick();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [token]);

  return (
    <>
      <button
        type="button"
        className="chat-header-icon"
        aria-label="Chat"
        onClick={() => {
          localStorage.setItem(SINCE_KEY, new Date().toISOString());
          setCount(0);
          navigate("/chat");
        }}
      >
        <i className="pi pi-comments" />
        {count ? <span className="chat-badge">{count > 99 ? "99+" : count}</span> : null}
      </button>
      <button
        type="button"
        className="chat-header-icon"
        aria-label="Chat activity"
        onClick={() => {
          const since = localStorage.getItem(SINCE_KEY);
          void api
            .get<ChatActivityItem[]>(`/chat/notifications/activity?limit=30${since ? `&since=${encodeURIComponent(since)}` : ""}`)
            .then((rows) => {
              setActivity(rows);
              setOpen(true);
            })
            .catch((error: Error) => toast.error(error.message));
        }}
      >
        <i className="pi pi-bell" />
      </button>
      {open ? (
        <div className="fixed inset-0 z-40" onClick={() => setOpen(false)}>
          <div className="absolute right-4 top-14 w-80 rounded-lg border bg-white p-3 shadow-xl" onClick={(event) => event.stopPropagation()}>
            <p className="mb-2 text-sm font-semibold">Chat activity</p>
            {activity.map((item, index) => (
              <div key={`${item.message_id}-${index}`} className="border-t py-2 text-xs">
                <p className="font-medium">{item.title}</p>
                <p className="text-gray-500">{item.body}</p>
              </div>
            ))}
            {activity.length === 0 ? <p className="text-xs text-gray-500">No recent chat activity</p> : null}
          </div>
        </div>
      ) : null}
    </>
  );
}
