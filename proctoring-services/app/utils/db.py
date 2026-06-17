import os
import psycopg2
import psycopg2.pool
import redis

db_pool: psycopg2.pool.ThreadedConnectionPool | None = None
redis_client: redis.Redis | None = None

def init_db():
    global db_pool
    database_url = os.getenv("DATABASE_URL")
    if not database_url:
        # Fallback only if absolutely necessary, but preferred to fail if missing
        database_url = "postgresql://postgres:postgres@postgres:5432/hiring_platform"
    print(f"Connecting to DB with: {database_url}")
    db_pool = psycopg2.pool.ThreadedConnectionPool(1, 10, database_url)

def init_redis():
    global redis_client
    redis_url = os.getenv("REDIS_URL", "redis://redis:6379")
    redis_client = redis.from_url(redis_url, decode_responses=True)

def get_db():
    """Get a connection from the pool."""
    if not db_pool:
        init_db()
    return db_pool.getconn()

def put_db(conn):
    """Return a connection to the pool."""
    if db_pool:
        db_pool.putconn(conn)

def get_redis():
    if not redis_client:
        init_redis()
    return redis_client

def close_connections():
    if db_pool:
        db_pool.closeall()
    if redis_client:
        redis_client.close()
