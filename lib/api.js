// Calls from the browser to the API routes. Each returns the up-to-date account.
let queue = Promise.resolve();

async function send(method, url, body) {
  let response;
  let data;
  try {
    response = await fetch(url, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body && JSON.stringify(body),
    });
    data = await response.json();
  } catch {
    throw new Error('Could not reach the server. Check your connection and try again.');
  }
  if (!response.ok) throw Object.assign(new Error(data.error), { status: response.status });
  return data;
}

// One request at a time, so replies always arrive in the order the changes were made.
export function api(method, url, body) {
  const result = queue.then(() => send(method, url, body));
  queue = result.catch(() => {});
  return result;
}
