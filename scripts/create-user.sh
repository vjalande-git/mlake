#!/usr/bin/env bash
set -euo pipefail

USER_POOL_ID="eu-west-1_F8tkkeUwD"
AWS_PROFILE_NAME="${AWS_PROFILE:-dev-varun}"

usage() {
  echo "Usage: $0 <email> [password]"
  echo ""
  echo "Creates a confirmed Cognito user with the given email."
  echo "If password is omitted, a random one is generated."
  echo ""
  echo "Examples:"
  echo "  $0 alice@example.com"
  echo "  $0 alice@example.com 'MyP@ss1234!'"
  exit 1
}

generate_password() {
  python3 -c "
import random, string
lower = random.choices(string.ascii_lowercase, k=4)
upper = random.choices(string.ascii_uppercase, k=4)
digits = random.choices(string.digits, k=4)
special = random.choices('!@#%^&*', k=2)
all_chars = lower + upper + digits + special
random.shuffle(all_chars)
print(''.join(all_chars))
"
}

[[ $# -lt 1 ]] && usage

EMAIL="$1"
PASSWORD="${2:-$(generate_password)}"

echo "Creating user: $EMAIL"

AWS_PROFILE="$AWS_PROFILE_NAME" aws cognito-idp admin-create-user \
  --user-pool-id "$USER_POOL_ID" \
  --username "$EMAIL" \
  --user-attributes Name=email,Value="$EMAIL" Name=email_verified,Value=true \
  --message-action SUPPRESS \
  --query "User.Username" --output text

AWS_PROFILE="$AWS_PROFILE_NAME" aws cognito-idp admin-set-user-password \
  --user-pool-id "$USER_POOL_ID" \
  --username "$EMAIL" \
  --password "$PASSWORD" \
  --permanent

echo ""
echo "User created successfully!"
echo "  Email:    $EMAIL"
echo "  Password: $PASSWORD"
