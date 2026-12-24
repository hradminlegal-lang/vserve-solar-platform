import { z } from 'zod';

/** Questions and answers. Everything waits for VServe staff before others can see it. */
export const TOPICS = ['start', 'price', 'battery', 'care', 'rules', 'work'] as const;
export type Topic = (typeof TOPICS)[number];
export const TOPIC_LABEL: Record<Topic, string> = {
  start: 'Getting started',
  price: 'Prices and quotes',
  battery: 'Batteries and brownouts',
  care: 'Cleaning and repairs',
  rules: 'Permits and net metering',
  work: 'For technicians and companies',
};
export const isTopic = (v: unknown): v is Topic => (TOPICS as readonly unknown[]).includes(v);

export type Badge = 'customer' | 'technician' | 'company' | 'vserve';

const name = z.string().trim().min(2, 'Type the name to show.').max(40, 'Use a shorter name.');
export const AskSchema = z.object({
  topic: z.enum(TOPICS, { message: 'Choose a topic.' }),
  title: z
    .string()
    .trim()
    .min(10, 'Write your question in at least 10 letters.')
    .max(140, 'Keep the question under 140 letters. Put the rest in the details.'),
  body: z.string().trim().max(2000, 'Keep the details under 2,000 letters.'),
  name,
});
export type AskInput = z.infer<typeof AskSchema>;
export const AnswerSchema = z.object({
  question: z.string().uuid(),
  body: z
    .string()
    .trim()
    .min(10, 'Write at least 10 letters.')
    .max(2000, 'Keep it under 2,000 letters.'),
  name,
});
export type AnswerInput = z.infer<typeof AnswerSchema>;

export interface Writer {
  name: string;
  badge: Badge;
  /** Name of the checked company this person works for. */
  company: string | null;
  /** Made-up post from the demo data. */
  sample: boolean;
}
export interface Question {
  id: string;
  topic: Topic;
  title: string;
  body: string;
  by: Writer;
  answers: number;
  createdAt: string;
}
export interface Answer {
  id: string;
  body: string;
  by: Writer;
  createdAt: string;
}
export interface MyPost {
  id: string;
  questionId: string;
  title: string | null;
  body: string;
  status: 'pending' | 'published' | 'hidden';
  note: string | null;
  createdAt: string;
}
export interface QueueItem {
  id: string;
  /** For an answer: the question it belongs to. */
  question: string | null;
  topic: Topic | null;
  title: string | null;
  body: string;
  by: Writer;
  status: 'pending' | 'published' | 'hidden';
  reports: string[];
  createdAt: string;
}
