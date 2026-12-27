export function getAiHelp() {
  return `Flatkey CLI protocol for agents

Setup:
- Prefer browser auth: flatkey login
- Or env: FLATKEY_API_KEY=<key>
- Create a key at https://console.flatkey.ai/keys
- Or save key: flatkey onboard --api-key <key>
- Use --json for machine-readable output.

JSON mode:
- stdout contains only JSON.
- stderr contains JSON errors on failure.
- ASCII animation and human logs are disabled.

Commands:
- flatkey image generate --prompt "<prompt>" --json [--model <model>] [--file <path>] [--image-url <url>] [--output image.png]
- flatkey image generate --prompt "<prompt>" --json --model gpt-image-2.6-flare --output-format gif [--frame-count 9] [--frame-duration-ms 200] [--quality high] [--complexity low] [--output loop.gif]
- flatkey video generate --prompt "<prompt>" --json [--model seedance-2.0] [--file <path>] [--image-url <url>] [--video-url <url>] [--ratio 16:9] [--resolution 720p] [--no-wait] [--output video.mp4]
- flatkey video copy --source input.mp4 --json [--model seedance-2.0] [--frame-ratio 80] [--depth-resolution 480p] [--output video.mp4]
- flatkey video status <task-id> --json
- flatkey video download <task-id> --output video.mp4 --json
- flatkey audio generate --prompt "<text>" --json [--voice-id <voice_id>] [--model eleven_multilingual_v2] [--output speech.mp3]
- flatkey audio sfx --prompt "<sound>" --json [--duration <seconds>] [--output sfx.mp3]
- flatkey audio music --prompt "<music prompt>" --json [--music-length-ms <ms>] [--output music.mp3]
- flatkey audio voices --json
- flatkey text generate --prompt "<prompt>" --json [--model gpt-5.5] [--output text.txt]
- flatkey credits --json
- flatkey status --json
- flatkey models --json [--type image|video|audio|text] [--pricing]
- flatkey login [--no-open] [--console-url <url>]
- flatkey logout
- flatkey auth status --json
- flatkey help --ai

Environment:
- FLATKEY_API_KEY: Flatkey API key.
- ROUTER_ORIGIN: Override the API router origin (generation, models, credits, status), e.g. staging router.
- CONSOLE_ORIGIN: Override the console origin (login, uploads, public rates), e.g. staging console.
- Default router: https://router.flatkey.ai
- FLATKEY_VIDEO_WAIT_TIMEOUT_MS controls how long generate waits for a video (default 600000).

Recovery:
- Missing key: create one at https://console.flatkey.ai/keys, then run flatkey onboard --api-key <key> or set FLATKEY_API_KEY.
- Image and video commands select a compatible model from the account catalog. Set --model to use a specific model. An offline --dry-run previews the route without submitting or uploading media.
- Blocked images and empty image results exit with an error. JSON errors retain the available code, HTTP status and requestId.
- When a video error includes taskId, use video status and video download with that ID.
- Use --no-wait with video generate or video copy to get a task ID as soon as the service accepts an asynchronous job.
- Unknown voice: run flatkey audio voices --json, then retry with a listed voice_id.
- API failure: inspect stderr JSON or HTTP message, then retry only after fixing request or credits.
`;
}

export function getHumanHelp() {
  return `Usage: flatkey <command> [options]

Commands:
  login                         Authorize CLI in browser
  logout                        Remove saved Flatkey API key
  auth status                    Show saved auth state
  onboard --api-key <key>        Save Flatkey API key from https://console.flatkey.ai/keys
  image generate --prompt <txt>  Generate image
  image upload --file <path>     Upload local image and return a temporary URL
  video generate --prompt <txt>  Generate video
  video copy --source <mp4>       Recreate a 5-15s video from Depth Anything V2 motion
  video status <task-id>          Show the current video task state
  video download <task-id>        Save a completed video
  audio generate --prompt <txt>  Generate speech with ElevenLabs voices
  audio sfx --prompt <txt>       Generate sound effects
  audio music --prompt <txt>     Generate music
  audio voices                   List available voices
  text generate --prompt <txt>   Generate text
  credits                        Show remaining credits
  status                         Show usage/status
  models                         List available models
  help --ai                      Print agent-focused usage guide

Global options:
  --json                         Print machine-readable JSON
  --file <path>                   Attach local media input
  --image-url <url>               Add remote image input, repeatable
  --video-url <url>               Add remote video input, repeatable
  --output, -o <file>             Write generated output to a local file
  --dry-run                      Preview a media request offline
  --verbose                      Print request/response logs to stderr
  --base-url <url>               Override Flatkey router URL

Environment:
  ROUTER_ORIGIN                  Override API router origin
  CONSOLE_ORIGIN                 Override console origin (login, uploads, public rates)
  --console-url <url>            Override Flatkey console URL for login

Video options:
  --ratio <value>                 16:9, 9:16, 4:3, 3:4, 21:9, 1:1, or adaptive
  --resolution <value>            768P (default) or 2K for MiniMax H3. Other models accept 480p, 720p, 1080p
  --no-wait                      Return the task ID when an asynchronous video is submitted

Image options (gpt image models):
  --size <size>                   Image size, e.g. 1024x1024
  --quality <quality>             Image quality, e.g. high
  --output-format <format>        png, jpeg, webp, or gif
  --frame-count <count>           Animation frames for gif output
  --frame-duration-ms <ms>        Milliseconds per gif frame
  --complexity <level>            Animation complexity, e.g. low
`;
}

const COMMAND_HELP = {
  audio: `Usage: flatkey audio <action> [options]

Actions:
  generate --prompt <txt>        Generate speech
  sfx --prompt <txt>             Generate sound effects
  music --prompt <txt>           Generate music
  voices                         List available voices

Options:
  --json                         Print machine-readable JSON
  --output, -o <file>             Write generated output to a local file
  --model <model>                Override model id
  --voice-id <voice_id>           Voice id for speech generation
  --duration <seconds>            Duration for sound effects
  --music-length-ms <ms>          Music length in milliseconds
  --help                         Show audio help`,
  "audio generate": `Usage: flatkey audio generate --prompt <txt> [options]

Options:
  --voice-id <voice_id>           Voice id
  --model <model>                Model id, default eleven_multilingual_v2
  --stability <0..1>              Voice stability
  --similarity-boost <0..1>       Voice similarity boost
  --style <0..1>                 Voice style
  --output, -o <file>             Write speech file
  --json                         Print machine-readable JSON`,
  "audio music": `Usage: flatkey audio music --prompt <txt> [options]

Options:
  --music-length-ms <ms>          Music length in milliseconds
  --output, -o <file>             Write music file
  --json                         Print machine-readable JSON`,
  "audio sfx": `Usage: flatkey audio sfx --prompt <txt> [options]

Options:
  --duration <seconds>            Sound effect duration
  --output, -o <file>             Write sound effect file
  --json                         Print machine-readable JSON`,
  "audio voices": `Usage: flatkey audio voices [options]

Options:
  --json                         Print machine-readable JSON`,
  credits: `Usage: flatkey credits [options]

Options:
  --json                         Print machine-readable JSON`,
  auth: `Usage: flatkey auth <action> [options]

Actions:
  status                         Show saved auth state

Options:
  --json                         Print machine-readable JSON`,
  "auth status": `Usage: flatkey auth status [options]

Options:
  --json                         Print machine-readable JSON`,
  help: `Usage: flatkey help [command] [options]

Options:
  --ai                           Print agent-focused usage guide`,
  image: `Usage: flatkey image <command> [options]

Commands:
  generate --prompt <txt>        Generate image
  upload --file <path>           Upload local image and return a temporary URL

Options:
  --json                         Print machine-readable JSON`,
  "image upload": `Usage: flatkey image upload --file <path> [options]

Options:
  --file <path>                  Local image file to upload
  --dry-run                      Preview the upload offline
  --json                         Print machine-readable JSON`,
  "image generate": `Usage: flatkey image generate --prompt <txt> [options]

Options:
  --model <model>                Account model id for GPT Image, Gemini, Seedream, or Grok
  --size <size>                  Model-specific image size or resolution
  --quality <quality>             Image quality for supported models
  --n <count>                    Number of images for supported models
  --output-format <format>        png, jpeg, webp or gif for GPT Image. Seedream 5 accepts png or jpeg
  --frame-count <count>           Animation frames for gif output, gpt image models only
  --frame-duration-ms <ms>        Milliseconds per gif frame, gpt image models only
  --complexity <level>            Animation complexity, e.g. low; gpt image models only
  --watermark <true|false>        Seedream's "AI-generated" mark in the corner, default false
  --file <path>                  Local image input, repeatable
  --image-url <url>               Remote image input, repeatable
  --output, -o <file>             Write image file
  --json                         Print machine-readable JSON`,
  models: `Usage: flatkey models [options]

Options:
  --type <type>                  Filter: image, video, audio, or text
  --pricing                      Show published PLG rates in USD
  --json                         Print machine-readable JSON`,
  login: `Usage: flatkey login [options]

Options:
  --no-open                      Print approval URL without opening a browser
  --console-url <url>            Override Flatkey console URL
  --json                         Print machine-readable JSON`,
  logout: `Usage: flatkey logout [options]

Options:
  --json                         Print machine-readable JSON`,
  onboard: `Usage: flatkey onboard --api-key <key>

Create a Flatkey API key first:
  https://console.flatkey.ai/keys

Options:
  --api-key <key>                Flatkey API key to save`,
  status: `Usage: flatkey status [options]

Options:
  --json                         Print machine-readable JSON`,
  text: `Usage: flatkey text generate --prompt <txt> [options]

Options:
  --model <model>                Model id, default gpt-5.5
  --output, -o <file>             Write text file
  --json                         Print machine-readable JSON`,
  "text generate": `Usage: flatkey text generate --prompt <txt> [options]

Options:
  --model <model>                Model id, default gpt-5.5
  --output, -o <file>             Write text file
  --json                         Print machine-readable JSON`,
  version: `Usage: flatkey version [options]

Aliases:
  flatkey --version
  flatkey -v

Options:
  --json                         Print machine-readable JSON`,
  video: `Usage: flatkey video <command> [options]

Commands:
  generate --prompt <txt>        Generate video
  copy --source <mp4>            Recreate a 5-15s video from local depth motion
  status <task-id>               Show the current video task state
  download <task-id>             Save a completed video

Options:
  --model <model>                Select a video model available to your account
  --duration <seconds>            Video duration, default 5 for MiniMax H3 and Seedance 2.5
  --ratio <value>                 16:9, 9:16, 4:3, 3:4, 21:9, 1:1, or adaptive
  --resolution <value>            768P (default) or 2K for MiniMax H3. Other models accept 480p, 720p, 1080p
  --no-wait                      Return the task ID when an asynchronous video is submitted
  --generate-audio <true|false>   Generate audio, default true
  --output, -o <file>             Write video file
  --json                         Print machine-readable JSON`,
  "video copy": `Usage: flatkey video copy --source <mp4> [options]

Options:
  --source <mp4>                  Local source video, must be 5-15 seconds
  --frame-ratio <20..100>         Percent of frames kept for depth, default 100
  --depth-resolution <value>      original, 480p, or 320p; default 480p
  --depth-location <dir>          Directory for temporary depth video files
  --keep-depth                    Keep generated depth video and reference frames
  --model <model>                Select a video model available to your account
  --prompt <txt>                 Prompt override for copy generation
  --duration <seconds>            Must match source duration, 5-15 seconds
  --ratio <value>                 16:9, 9:16, 4:3, 3:4, 21:9, or 1:1
  --resolution <value>            768P (default) or 2K for MiniMax H3. Other models accept 480p, 720p, 1080p
  --no-wait                      Return the task ID when an asynchronous video is submitted
  --generate-audio <true|false>   Generate audio, default true
  --fps <fps>                    Frames per second
  --output, -o <file>             Write video file
  --json                         Print machine-readable JSON`,
  "video generate": `Usage: flatkey video generate --prompt <txt> [options]

Options:
  --model <model>                Select a video model available to your account
  --duration <seconds>            Video duration, default 5 for MiniMax H3 and Seedance 2.5
  --ratio <value>                 16:9, 9:16, 4:3, 3:4, 21:9, 1:1, or adaptive. Seedance 2.5 first frames use adaptive
  --resolution <value>            768P (default) or 2K for MiniMax H3. Other models accept 480p, 720p, 1080p
  --no-wait                      Return the task ID when an asynchronous video is submitted
  --generate-audio <true|false>   Generate audio, default true
  --image <file>                  Upload local reference image, repeatable
  --image-url <url>               Add reference image URL, repeatable
  --file <path>                   Local reference image or video, repeatable
  --first-frame <file>            Upload local first frame image
  --video-url <url>               Add reference video URL, repeatable; Seedance 2.5 supports up to 10
  --first-frame-url <url>         Add first frame image URL
  --last-frame <file>             Upload local last frame image
  --last-frame-url <url>          Add last frame image URL
  --fps <fps>                    Frames per second
  --output, -o <file>             Write video file
  --json                         Print machine-readable JSON`,
  "video status": `Usage: flatkey video status <task-id> [--json]

Use --task-id <id> or supply the ID after status. This queries the existing task once.`,
  "video download": `Usage: flatkey video download <task-id> [-o <file>] [--json]

Use --task-id <id> or supply the ID after download. The command checks the task state and saves the completed video.`,
};

export function getCommandHelp(group, action) {
  const key = action ? `${group} ${action}` : group;
  const help = COMMAND_HELP[key];
  if (!help) {
    throw new Error(`Unknown help topic: ${key}`);
  }
  return help;
}
