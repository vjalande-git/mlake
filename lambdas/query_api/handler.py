"""Lambda handler wrapping the FastAPI app via Mangum."""

from mangum import Mangum
from app import app

# Mangum adapts FastAPI for Lambda/API Gateway
handler = Mangum(app, lifespan="off")
