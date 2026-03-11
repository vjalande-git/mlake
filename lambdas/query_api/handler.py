"""Lambda handler wrapping the FastAPI app via Mangum.

Supports both API Gateway (REST) and Lambda Function URL events.
"""

from mangum import Mangum
from app import app

# Mangum auto-detects the event source (API GW v1/v2, ALB, Function URL)
handler = Mangum(app, lifespan="off")
