export async function parseJson<T>(res: Response): Promise<T> {
  const text = await res.text();
  try {
    return JSON.parse(text) as T;
  } catch (err) {
    console.error(
      `[parseJson] Failed to parse JSON from ${res.url} (status: ${res.status}):\n${text}`,
    );
    throw err;
  }
}
