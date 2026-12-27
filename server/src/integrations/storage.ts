import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { v2 as cloudinary } from 'cloudinary';
import { env } from '../config/env';
import { Photo } from '../models/index';

export type ImageType = 'jpg' | 'png' | 'webp';
export interface ImageStore {
  save(householdId: string, data: Buffer, type: ImageType): Promise<string>;
  read(householdId: string, name: string): Promise<Buffer | null>;
  removeHousehold(householdId: string): Promise<void>;
}

/** Decided by the file's own bytes; the name and MIME type sent by the client are ignored. */
export function sniffImage(b: Buffer): ImageType | null {
  if (b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  return null;
}

const address = (householdId: string, name: string) => `/api/v1/files/${householdId}/${name}`;
const validAddress = (householdId: string, name: string) => /^[a-f0-9]{24}$/.test(householdId) && /^[a-f0-9-]{36}\.(jpg|png|webp)$/.test(name);

/** Survives restarts on hosts that erase local files, and needs no extra account. */
const databaseStore: ImageStore = {
  async save(householdId, data, type) {
    const name = `${randomUUID()}.${type}`;
    await Photo.create({ _id: name, householdId, data });
    return address(householdId, name);
  },
  async read(householdId, name) {
    if (!validAddress(householdId, name)) return null;
    return (await Photo.findOne({ _id: name, householdId }))?.data ?? null;
  },
  async removeHousehold(householdId) { await Photo.deleteMany({ householdId }); },
};

const diskStore = (root: string): ImageStore => ({
  async save(householdId, data, type) {
    const name = `${randomUUID()}.${type}`;
    await mkdir(path.join(root, householdId), { recursive: true });
    await writeFile(path.join(root, householdId, name), data);
    return address(householdId, name);
  },
  async read(householdId, name) {
    if (!validAddress(householdId, name)) return null;
    return readFile(path.join(root, householdId, name)).catch(() => null);
  },
  async removeHousehold(householdId) {
    if (/^[a-f0-9]{24}$/.test(householdId)) await rm(path.join(root, householdId), { recursive: true, force: true });
  },
});

const cloudStore: ImageStore = {
  save: (householdId, data) =>
    new Promise((resolve, reject) => {
      cloudinary.uploader
        .upload_stream({ folder: `homestock/${householdId}`, public_id: randomUUID(), resource_type: 'image', transformation: { width: 1600, height: 1600, crop: 'limit' } },
          (error, result) => (result ? resolve(result.secure_url) : reject(new Error(error?.message ?? 'Upload failed'))))
        .end(data);
    }),
  read: async () => null,
  async removeHousehold(householdId) { await cloudinary.api.delete_resources_by_prefix(`homestock/${householdId}/`); },
};

function configureCloudinary(url: string): ImageStore {
  const { username, password, hostname } = new URL(url);
  cloudinary.config({ cloud_name: hostname, api_key: decodeURIComponent(username), api_secret: decodeURIComponent(password), secure: true });
  return cloudStore;
}
export const imageStore: ImageStore = env.CLOUDINARY_URL ? configureCloudinary(env.CLOUDINARY_URL) : env.UPLOAD_DIR ? diskStore(path.resolve(env.UPLOAD_DIR)) : databaseStore;
