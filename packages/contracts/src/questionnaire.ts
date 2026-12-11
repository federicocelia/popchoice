import { z } from 'zod';
import { answerSchema } from './answer.js';

export const questionnaireSchema = answerSchema;

export type QuestionnaireDto = z.infer<typeof questionnaireSchema>;
