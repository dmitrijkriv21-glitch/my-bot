export class Message {
  constructor(raw) {
    let obj = raw;
    if (raw.message) obj = raw.message;

    this.Id = obj.id || 0;
    this.PeerId = obj.peer_id || 0;
    this.FromId = obj.from_id || 0;
    this.ConversationMessageId = obj.conversation_message_id || 0;
    this.Text = obj.text || '';
    this.TextOrigin = obj.text || '';
    this.Date = obj.date || 0;
    this.Payload = obj.payload || null;
    this.IsEdit = false;
    this.IsNew = false;
    this.Attachments = obj.attachments || null;
    this.FwdMessages = obj.fwd_messages || null;
    this.ReplyMessage = obj.reply_message || null;
    this.ReplyMessageId = obj.reply_message?.id || 0;

    if (obj.action) {
      this.ActionType = obj.action.type || '';
      this.ActionMemberId = obj.action.member_id || 0;
    } else {
      this.ActionType = '';
      this.ActionMemberId = 0;
    }

    // Callback button
    this.IsCallback = !!raw.event_id;
    this.EventId = raw.event_id || null;
    if (this.IsCallback) {
      this.PeerId = raw.peer_id || 0;
      this.FromId = raw.user_id || 0;
      this.ConversationMessageId = raw.conversation_message_id || 0;
      this.Payload = raw.payload || null;
      this.Text = '';
    }
  }

  get IsChat() { return this.PeerId > 2_000_000_000; }
  get ChatId() { return this.PeerId > 2_000_000_000 ? this.PeerId - 2_000_000_000 : this.PeerId; }

  getChat() {
    return {
      PeerId: this.PeerId,
      FromId: this.FromId,
      Text: this.Text,
      ConversationMessageId: this.ConversationMessageId,
      IsChat: this.IsChat,
      ChatId: this.ChatId
    };
  }

  static parse(raw) { return new Message(raw); }
}