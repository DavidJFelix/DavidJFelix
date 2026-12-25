### feat(revision-city): show the harness model the answer shape of submit_answer

The chunk review ask and the finding check now send the one answer form that their instructions ask
for. The harness shows it to the model as the schema of `submit_answer`, and OpenCode keeps the open
schema. The two views differ on purpose. OpenCode refuses a call whose arguments do not match its
schema, and the model then answers a second time. With the open schema in OpenCode, each answer that
the parser repairs today still reaches the parser, and every repair stays. The shapes are plain JSON
Schema with only `type`, `properties`, `required`, `items` and `enum`, so each provider takes them.
A test holds that rule and keeps the shapes in step with the parser. The tool loop keeps the open
schema as the control. Tool definitions are not part of the chunk review key, so saved chunk reviews
stay valid.
