#!/usr/bin/env node
import "source-map-support/register";
import * as cdk from "aws-cdk-lib";
import { MlcDataLakeStack } from "../lib/mlc-data-lake-stack";

const ALLOWED_ACCOUNTS = ["911078380829"];

const app = new cdk.App();
const account = process.env.CDK_DEFAULT_ACCOUNT;

if (account && !ALLOWED_ACCOUNTS.includes(account)) {
  throw new Error(
    `Refusing to deploy to account ${account}. Allowed: ${ALLOWED_ACCOUNTS.join(", ")}`
  );
}

new MlcDataLakeStack(app, "MlcDataLakeStack", {
  env: {
    account,
    region: "eu-west-1",
  },
});
