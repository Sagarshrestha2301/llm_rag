import { z } from "zod";

export const objectId = z.string().regex(/^[a-f0-9]{24}$/i, "Invalid identifier");

const email = z.string().trim().toLowerCase().email("Enter a valid email address").max(254);
const password = z
  .string()
  .min(10, "Use at least 10 characters")
  .max(200, "Use at most 200 characters")
  .refine((value) => /[A-Za-z]/.test(value) && /[0-9]/.test(value), {
    message: "Include at least one letter and one number",
  });
const name = z.string().trim().min(1, "Enter your name").max(120);

export const registerSchema = z.object({ email, password, name });
export const loginSchema = z.object({
  email,
  password: z.string().min(1, "Enter your password").max(200),
});

export const createConversationSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  documentIds: z.array(objectId).max(100).default([]),
});

export const updateConversationSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    documentIds: z.array(objectId).max(100).optional(),
  })
  .refine((value) => value.title !== undefined || value.documentIds !== undefined, {
    message: "Provide a title or documentIds",
  });

export const sendMessageSchema = z.object({
  question: z.string().trim().min(1, "Ask a question").max(8_000),
});

export const deleteAccountSchema = z.object({
  password: z.string().min(1, "Enter your password").max(200),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
