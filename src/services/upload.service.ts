import { randomUUID } from "crypto";
import fs from "fs";
import path from "path";
import { env } from "../config/env";
import { badRequest, notFound } from "../utils/errors";

const MAX_BYTES = 5 * 1024 * 1024;

/** The type is read from the content, never from the name sent by the browser. */
function extensionOf(file: Buffer): string | null {
  if (file.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (file.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return "jpg";
  if (file.subarray(0, 4).toString("latin1") === "RIFF" && file.subarray(8, 12).toString("latin1") === "WEBP") return "webp";
  if (file.subarray(0, 5).toString("latin1") === "%PDF-") return "pdf";
  return null;
}

export class UploadService {
  static readonly directory = path.resolve(env.UPLOAD_DIR);
  static readonly documentDirectory = path.resolve(env.DOCUMENT_DIR);

  /**
   * Saves an image or a PDF under a random name and returns that name.
   * With an owner (organization or hotel id), the file is private and kept in that owner's folder.
   */
  static async save(contentBase64: string, ownerId?: string): Promise<string> {
    const file = Buffer.from(contentBase64.replace(/^data:[^,]*,/, ""), "base64");
    if (file.length > MAX_BYTES) throw badRequest("Le fichier dépasse 5 Mo.", "TOO_LARGE");
    const extension = extensionOf(file);
    if (!extension) throw badRequest("Format non accepté. Envoyez une image JPG, PNG ou WebP, ou un PDF.", "BAD_FILE_TYPE");

    const directory = ownerId ? path.join(this.documentDirectory, ownerId) : this.directory;
    await fs.promises.mkdir(directory, { recursive: true });
    const name = `${randomUUID()}.${extension}`;
    await fs.promises.writeFile(path.join(directory, name), file);
    return name;
  }

  /** Path on disk of a private document. The two parts come from the address: only our own names are accepted. */
  static async documentPath(ownerId: string, name: string): Promise<string> {
    if (!/^[0-9a-f-]{36}$/.test(ownerId) || !/^[0-9a-f-]{36}\.(png|jpg|webp|pdf)$/.test(name)) throw notFound("Document non trouvé.");
    const file = path.join(this.documentDirectory, ownerId, name);
    await fs.promises.access(file).catch(() => { throw notFound("Document non trouvé."); });
    return file;
  }
}
