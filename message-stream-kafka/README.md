# Relay · Learn Kafka with a delivery tracker

Follow four simulated couriers on a live map. Every two seconds, one Node.js producer sends four GPS events to Kafka. Two workers share the database writes. A separate WebSocket server reads all four couriers and pushes their positions to every open browser tab.

## Start locally

With Docker Desktop running in Linux container mode, open PowerShell in `message-stream-kafka`.

```powershell
docker compose up --build -d --wait
```

Open [Relay on localhost](http://127.0.0.1:3080/). If you have Node.js installed, `npm.cmd start` runs the same command. Dependencies are installed inside the Docker image.

| Component | Where to find it |
| --- | --- |
| Dashboard and WebSocket | http://127.0.0.1:3080 and ws://127.0.0.1:3080/live |
| Kafka 4.2.0 in KRaft mode | `127.0.0.1:9092` from your machine, `kafka:29092` inside Compose |
| PostgreSQL 17 | `db:5432` inside Compose. Use the SQL command below from PowerShell. |

The map is a fictional city drawn locally. No GPS device, map token or external API is required. Each route repeats every four minutes.

## Trace one update

1. Select **DL-1042**. Look at the bottom left of the map for its partition **P0** and current offset. The darker line shows the distance travelled.
2. In **Consumer groups**, find P0 in each group. In `delivery-logs`, just one writer owns it. In `live-tracking`, the socket server owns it along with P1, P2 and P3.
3. Click **Pause view** and switch to **Database logs**. Match a recent P0 offset with its delivery ID, coordinates and writer. The panel reads PostgreSQL separately every two seconds, so it can trail the map. Resume to see new events.
4. Open a second tab. Both tabs get location updates from the same WebSocket server. Opening a tab does not add another Kafka consumer.

```text
                         delivery.locations
courier simulator ───►  [ P0 | P1 | P2 | P3 ]
                            │             │
              delivery-logs │             │ live-tracking
                  ┌─────────┴──────┐      └─────► socket ───► browser tabs
                  ▼                ▼
               writer-1         writer-2
                  └───────┬────────┘
                          ▼
                      PostgreSQL
```

## Read the implementation in this order

| File | What to look for |
| --- | --- |
| [compose.yaml](compose.yaml) and [init.js](init.js) | One broker, one topic, four partitions. The setup container exits successfully after creating the topic. |
| [routes.js](routes.js) and [producer.js](producer.js) | Each record has a delivery ID as its key and a JSON value with coordinates and time. The producer explicitly chooses one partition per courier to guarantee an even demo. In a larger system, hashing the key allows many deliveries to share a partition. |
| [kafka.js](kafka.js) | Both groups subscribe to the same topic. The group ID decides which consumers share assignments. Each group stores its own next offset for each partition. |
| [writer.js](writer.js) and [schema.sql](schema.sql) | Two instances run the same code. Each awaits its SQL insert. A replay after an insert but before an offset commit cannot create a second row for the same partition and offset. |
| [socket.js](socket.js) | The single consumer in the second group broadcasts GPS events. A separate inspection loop reads Kafka assignments and the latest 12 database rows. |
| [public/app.js](public/app.js) and [public/map.js](public/map.js) | The browser receives events, keeps the latest position per courier and renders the selected route. |

**Why offsets repeat.** P0 offset 42 and P1 offset 42 are different records. Kafka orders events within a partition. A committed offset of 43 means the group should read offset 43 next. Reading a record does not remove it from Kafka. A new group can replay retained records.

**Why two groups.** If the socket server joined `delivery-logs`, it would compete with the writers for partitions. Some updates would reach the map and miss the database, while other updates would reach the database and miss the map.

## Experiment 1 · Watch a rebalance

Keep the Consumer groups panel open. Stop one worker.

```powershell
docker compose stop writer-2
```

After Kafka reassigns the partitions, writer-1 owns all four. The WebSocket group stays independent and the map keeps moving. Look at recent database rows to see the writer change.

```powershell
docker compose start writer-2
docker compose logs --tail 12 writer-1 writer-2
```

Wait for the next rebalance. Both workers should have two partitions again. The exact pair can change. With four partitions, a fifth writer in the same group would have no partition to read.

## Experiment 2 · Build up lag and catch up

Stop both writers for about 15 seconds. The map keeps moving while the database log stops advancing.

```powershell
docker compose stop writer-1 writer-2
Start-Sleep -Seconds 15
docker compose exec kafka /opt/kafka/bin/kafka-consumer-groups.sh --bootstrap-server kafka:29092 --describe --group delivery-logs
docker compose start writer-1 writer-2
```

Run the describe command again after a few seconds. Compare CURRENT-OFFSET (the group's next committed read position) with LOG-END-OFFSET (the partition's end). Their difference is LAG. The restarted writers consume the backlog. A small transient lag is normal as updates continue.

## Inspect the data directly

```powershell
docker compose exec kafka /opt/kafka/bin/kafka-topics.sh --bootstrap-server kafka:29092 --describe --topic delivery.locations
docker compose exec kafka /opt/kafka/bin/kafka-consumer-groups.sh --bootstrap-server kafka:29092 --describe --group live-tracking
docker compose exec db psql -U relay -c "SELECT * FROM locations ORDER BY recorded_at DESC, partition_id LIMIT 12"
```

## Tests and shutdown

With Node.js 24 on the host, run these commands from the project directory.

```powershell
npm.cmd ci
npm.cmd test
npm.cmd run test:live
```

The first test checks route calculations and partition mapping. The live test requires both writers and the socket server running. It checks both groups and matches actual WebSocket events to stored rows across all four partitions.

```powershell
docker compose down
```

This stops the simulation and keeps the named data volumes. The topic has a one-day retention setting. PostgreSQL keeps accumulating rows while running, so stop the stack when finished. This is a local learning setup with one broker, no replica redundancy and local demo credentials.

## Documentation

- [Apache Kafka introduction](https://kafka.apache.org/42/getting-started/introduction/) and [quick start](https://kafka.apache.org/42/getting-started/quickstart/)
- [KafkaJS producer and partitioning](https://kafka.js.org/docs/producing)
- [KafkaJS consumers and offset commits](https://kafka.js.org/docs/consuming)
- [KafkaJS admin client](https://kafka.js.org/docs/admin)
