
/*
 * File: App.tsx
 * Purpose: Main user interface of the Chrome extension popup.
 * Responsibilities:
 * 1. Captures the complete webpage in viewport-sized sections.
 * 2. Uses the initial page height to prevent endless capture loops.
 * 3. Restores the original webpage scroll position.
 * 4. Sends all screenshots to the content script for rebuilding.
 * 5. Stops the rebuild and restores the original webpage.
 */

import { useState } from "react";

type ScreenshotSection = {
    screenshot: string;
    scrollY: number;
};

type ExtensionResponse = {
    success: boolean;
    message?: string;
};

type PrepareResponse = ExtensionResponse & {
    pageHeight: number;
    viewportHeight: number;
    viewportWidth: number;
    originalScrollY: number;
};

type ScrollResponse = ExtensionResponse & {
    scrollY: number;
    pageHeight: number;
};

// Gets the active browser tab.
async function getActiveTab(): Promise<chrome.tabs.Tab> {
    const [tab] = await chrome.tabs.query({
        active: true,
        currentWindow: true,
    });

    if (tab.id === undefined || tab.windowId === undefined) {
        throw new Error("No active tab found.");
    }

    return tab;
}

// Sends a message to the content script.
async function sendTabMessage<T>(
    tabId: number,
    message: object
): Promise<T> {
    const response = await chrome.tabs.sendMessage(tabId, message);

    if (!response) {
        throw new Error(
            "No response received. Reload the extension and webpage, then try again."
        );
    }

    return response as T;
}

// Waits between screenshot captures.
function delay(milliseconds: number): Promise<void> {
    return new Promise((resolve) => {
        window.setTimeout(resolve, milliseconds);
    });
}

// Captures the complete webpage and starts the rebuild.
async function startRebuild(
    onProgress: (message: string) => void
): Promise<ExtensionResponse> {

    const tab = await getActiveTab();
    const tabId = tab.id!;

    const captures: ScreenshotSection[] = [];

    let capturePrepared = false;
    let pageHeight = 0;
    let viewportHeight = 0;

    try {
        // Gets the initial webpage dimensions.
        onProgress("Preparing webpage...");

        const preparation = await sendTabMessage<PrepareResponse>(
            tabId,
            { type: "PREPARE_CAPTURE" }
        );

        if (!preparation.success) {
            throw new Error(
                preparation.message || "Unable to prepare webpage."
            );
        }

        capturePrepared = true;

        // Keeps the initial dimensions fixed for this capture.
        pageHeight = preparation.pageHeight;
        viewportHeight = preparation.viewportHeight;

        if (
            !Number.isFinite(pageHeight) ||
            !Number.isFinite(viewportHeight) ||
            pageHeight <= 0 ||
            viewportHeight <= 0
        ) {
            throw new Error("Invalid webpage dimensions received.");
        }

        // Calculates every required screenshot position in advance.
        const maxScrollY = Math.max(
            0,
            pageHeight - viewportHeight
        );

        const positions: number[] = [];

        for (
            let y = 0;
            y <= maxScrollY;
            y += viewportHeight
        ) {
            positions.push(y);
        }

        // Ensures the bottom edge is captured.
        if (positions[positions.length - 1] !== maxScrollY) {
            positions.push(maxScrollY);
        }

        // Prevents excessively large capture jobs.
        const maxSections = 120;

        if (positions.length > maxSections) {
            throw new Error(
                `This webpage requires ${positions.length} screenshots. ` +
                `The current safety limit is ${maxSections}.`
            );
        }

        // Captures only the positions calculated above.
        for (let i = 0; i < positions.length; i++) {

            const targetY = positions[i];

            onProgress(
                `Capturing webpage section ${i + 1} of ${positions.length}...`
            );

            // Scrolls to the required webpage position.
            const scrollResponse = await sendTabMessage<ScrollResponse>(
                tabId,
                {
                    type: "SCROLL_CAPTURE",
                    scrollY: targetY,
                }
            );

            if (!scrollResponse.success) {
                throw new Error(
                    scrollResponse.message || "Unable to scroll webpage."
                );
            }

            // Captures the currently visible webpage.
            const screenshot = await chrome.tabs.captureVisibleTab(
                tab.windowId!,
                { format: "png" }
            );

            if (!screenshot) {
                throw new Error(
                    `Unable to capture webpage section ${i + 1}.`
                );
            }

            captures.push({
                screenshot,
                scrollY: scrollResponse.scrollY,
            });

            // Waits before the next screenshot to respect Chrome limits.
            if (i < positions.length - 1) {
                await delay(550);
            }
        }

        if (captures.length === 0) {
            throw new Error("No webpage screenshots were captured.");
        }

    } finally {

        // Restores the original webpage scroll position.
        if (capturePrepared) {
            onProgress("Restoring original webpage position...");

            try {
                const restoreResponse =
                    await sendTabMessage<ExtensionResponse>(
                        tabId,
                        { type: "RESTORE_CAPTURE" }
                    );

                if (!restoreResponse.success) {
                    console.error(
                        "Scroll restoration failed:",
                        restoreResponse.message
                    );
                }

            } catch (restoreError) {
                console.error(
                    "Unable to restore original scroll position:",
                    restoreError
                );
            }
        }
    }

    // Sends all captured sections for reconstruction.
    onProgress("Rebuilding complete webpage...");

    const response = await sendTabMessage<ExtensionResponse>(
        tabId,
        {
            type: "START_REBUILD",
            captures,
            pageHeight,
            viewportHeight,
        }
    );

    if (!response.success) {
        throw new Error(
            response.message || "Unable to rebuild webpage."
        );
    }

    return response;
}

// Stops the rebuild and restores the original webpage.
async function stopRebuild(): Promise<ExtensionResponse> {

    const tab = await getActiveTab();

    const response = await sendTabMessage<ExtensionResponse>(
        tab.id!,
        { type: "STOP_SWARM" }
    );

    if (!response.success) {
        throw new Error(
            response.message || "Unable to restore webpage."
        );
    }

    return response;
}

export default function App() {

    const [status, setStatus] = useState("Ready");

    // Starts webpage capture and rebuilding.
    async function handleStartSwarm() {
        setStatus("Preparing webpage...");

        try {
            const response = await startRebuild(setStatus);

            setStatus(
                response.message || "Webpage rebuilt successfully."
            );

        } catch (error) {
            console.error("Start Rebuild Error:", error);

            setStatus(
                error instanceof Error
                    ? error.message
                    : "Unable to start webpage rebuilding."
            );
        }
    }

    // Stops the rebuild and restores the original webpage.
    async function handleStop() {
        setStatus("Restoring webpage...");

        try {
            const response = await stopRebuild();

            setStatus(
                response.message || "Original webpage restored."
            );

        } catch (error) {
            console.error("Stop Rebuild Error:", error);

            setStatus(
                error instanceof Error
                    ? error.message
                    : "Unable to restore webpage."
            );
        }
    }

    return (
        <main className="popup">

            <div className="eyebrow">
                BROWSER EXPERIMENT
            </div>

            <h1 className="title">
                Swarm Rebuild
            </h1>

            <p className="intro">
                a swarm of tiny cursors. One rebuilt webpage.
            </p>

            <div className="status">
                {status}
            </div>

            <button
                className="primary"
                onClick={handleStartSwarm}
            >
                Start Rebuild
            </button>

            <button
                className="secondary"
                onClick={handleStop}
            >
                Stop and Restore
            </button>

            <p className="footnote">
                Foundation Build .v0.1.0
            </p>

        </main>
    );
}
