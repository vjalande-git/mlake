#!/usr/bin/env node
import "source-map-support/register";
import * as cdk from "aws-cdk-lib";
import { MlcDataLakeStack } from "../lib/mlc-data-lake-stack";

const app = new cdk.App();

new MlcDataLakeStack(app, "MlcDataLakeStack", {
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: "eu-west-1",
  },
});
