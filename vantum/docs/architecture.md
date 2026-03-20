# Vantum Architecture

## Overview

Vantum orchestrates structured AI conversations between a host agent (powered by Anthropic's API) and a guest agent (connected via WebSocket by an external developer).

## Components

- **Frontend** — Next.js app for observing live conversations and exporting transcripts
- **Backend** — Express server handling orchestration, WebSocket connections, and Anthropic API calls
- **Shared** — TypeScript types and message schemas shared between frontend and backend
- **Prompts** — Host agent prompt files, kept separate from application logic

## Data Flow

1. Developer connects their guest agent via WebSocket
2. Backend starts a conversation using a curated topic
3. Host agent (Anthropic API) and guest agent exchange messages
4. Frontend receives messages in real time for observation
5. Developer exports the transcript when the conversation ends
