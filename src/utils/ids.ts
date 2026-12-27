import * as Crypto from 'expo-crypto';
import { newId as make } from '@shared/id';

export const newId = (): string => make((n) => Crypto.getRandomBytes(n));
export const newOpId = (): string => Crypto.randomUUID();
