import mongoose, { Schema, type InferSchemaType } from "mongoose";

const { model, models } = mongoose;

const CitationSchema = new Schema(
  {
    n: { type: Number },
    documentId: { type: String },
    documentName: { type: String },
    page: { type: Number },
    quote: { type: String },
    verified: { type: Boolean, default: false },
  },
  { _id: false },
);

const UserSchema = new Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    passwordHash: { type: String, required: true },
    role: { type: String, enum: ["user", "admin"], default: "user" },
  },
  { timestamps: true },
);

const SessionSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    tokenHash: { type: String, required: true, unique: true },
    csrfHash: { type: String, required: true },
    expiresAt: { type: Date, required: true, index: { expires: 0 } },
    userAgent: { type: String, default: "", maxlength: 300 },
  },
  { timestamps: true },
);

const DocumentSchema = new Schema(
  {
    owner: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    name: { type: String, required: true, maxlength: 512 },
    size: { type: Number, required: true, min: 0 },
    sha256: { type: String, required: true, length: 64 },
    pageCount: { type: Number, default: 0 },
    chunkCount: { type: Number, default: 0 },
    status: {
      type: String,
      enum: ["pending", "processing", "ready", "failed"],
      default: "pending",
      index: true,
    },
    storageKey: { type: String, required: true },
    mimeType: { type: String, default: "application/pdf" },
    error: { type: String, default: "" },
    indexedAt: { type: Date },
  },
  { timestamps: true },
);
DocumentSchema.index({ owner: 1, sha256: 1 }, { unique: true });
DocumentSchema.index({ owner: 1, createdAt: -1 });

const ConversationSchema = new Schema(
  {
    owner: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    title: { type: String, default: "New conversation", maxlength: 200 },
    documentIds: { type: [Schema.Types.ObjectId], default: [] },
    allDocuments: { type: Boolean, default: true },
    lastMessageAt: { type: Date, default: Date.now },
  },
  { timestamps: true },
);
ConversationSchema.index({ owner: 1, updatedAt: -1 });

const MessageSchema = new Schema(
  {
    conversation: { type: Schema.Types.ObjectId, ref: "Conversation", required: true },
    owner: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    role: { type: String, enum: ["user", "assistant"], required: true },
    content: { type: String, required: true, maxlength: 40_000 },
    status: { type: String, default: "" },
    citations: { type: [CitationSchema], default: [] },
    usage: { type: Schema.Types.Mixed, default: {} },
    timings: { type: Schema.Types.Mixed, default: {} },
  },
  { timestamps: true },
);
MessageSchema.index({ conversation: 1, createdAt: 1 });

const ProcessingJobSchema = new Schema(
  {
    owner: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    document: { type: Schema.Types.ObjectId, ref: "Document", required: true, index: true },
    status: {
      type: String,
      enum: ["queued", "running", "succeeded", "failed"],
      default: "queued",
      index: true,
    },
    attempts: { type: Number, default: 0 },
    error: { type: String, default: "" },
    startedAt: { type: Date },
    finishedAt: { type: Date },
  },
  { timestamps: true },
);

const UsageRecordSchema = new Schema(
  {
    owner: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    kind: { type: String, enum: ["chat", "ingest"], required: true },
    model: { type: String, default: "" },
    promptTokens: { type: Number, default: 0 },
    completionTokens: { type: Number, default: 0 },
  },
  { timestamps: true },
);

export type UserDocument = InferSchemaType<typeof UserSchema> & { _id: mongoose.Types.ObjectId };
export type SessionDocument = InferSchemaType<typeof SessionSchema> & {
  _id: mongoose.Types.ObjectId;
};
export type DocumentRecord = InferSchemaType<typeof DocumentSchema> & {
  _id: mongoose.Types.ObjectId;
};
export type ConversationRecord = InferSchemaType<typeof ConversationSchema> & {
  _id: mongoose.Types.ObjectId;
};
export type MessageRecord = InferSchemaType<typeof MessageSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const User = models.User ?? model("User", UserSchema);
export const Session = models.Session ?? model("Session", SessionSchema);
export const DocumentModel = models.Document ?? model("Document", DocumentSchema);
export const Conversation = models.Conversation ?? model("Conversation", ConversationSchema);
export const Message = models.Message ?? model("Message", MessageSchema);
export const ProcessingJob = models.ProcessingJob ?? model("ProcessingJob", ProcessingJobSchema);
export const UsageRecord = models.UsageRecord ?? model("UsageRecord", UsageRecordSchema);
