/**
 * SQLManager API Client Module
 * Handles HTTP requests to the FastAPI backend.
 */

export async function logRemote(message, level = 'INFO') {
    console.log(`[Remote Log] ${level}: ${message}`);
    try {
        await fetch('/api/log', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ message, level })
        });
    } catch (err) {
        console.error("Failed to send remote log:", err);
    }
}

export async function apiPost(endpoint, data) {
    const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
    });
    if (!res.ok) {
        const errorText = await res.text();
        throw new Error(errorText || `HTTP ${res.status}`);
    }
    return await res.json();
}

export async function apiGet(endpoint) {
    const res = await fetch(endpoint);
    if (!res.ok) {
        const errorText = await res.text();
        throw new Error(errorText || `HTTP ${res.status}`);
    }
    return await res.json();
}
