import {
  NextResponse,
} from "next/server";

import { GoogleBusinessError, googleBusinessHttpError, googleBusinessToken, googleBusinessRequest } from "@/lib/google-business-api";

export const dynamic =
  "force-dynamic";


const GOOGLE_ACCOUNTS_URL =
  "https://mybusinessaccountmanagement.googleapis.com/v1/accounts";

type GoogleBusinessAccount = {
  name: string;
  accountName?: string;
  type?: string;
  role?: string;
  verificationState?: string;
  vettedState?: string;
};

type GoogleAccountsResponse = {
  accounts?: GoogleBusinessAccount[];
};

export async function GET() {
  try {
    const accessToken = await googleBusinessToken();
    const response =
      await googleBusinessRequest(GOOGLE_ACCOUNTS_URL, accessToken);

    const result =
      (await response.json()) as
        GoogleAccountsResponse & {
          error?: {
            message?: string;
            status?: string;
          };
        };

    if (
      !response.ok
    ) {
      throw googleBusinessHttpError(response.status);
    }

    const accounts =
      result.accounts ??
      [];

    return NextResponse.json({
      success:
        true,

      connected:
        true,

      count:
        accounts.length,

      accounts:
        accounts.map(
          (account) => ({
            name:
              account.name,

            account_name:
              account.accountName ??
              "",

            type:
              account.type ??
              null,

            role:
              account.role ??
              null,

            verification_state:
              account.verificationState ??
              null,

            vetted_state:
              account.vettedState ??
              null,
          })
        ),
    });
  } catch (
    error
  ) {
    return NextResponse.json(
      {
        success:
          false,

        connected: !(error instanceof GoogleBusinessError && error.status === 401),

        message:
          error instanceof Error
            ? error.message
            : "Impossible de récupérer les comptes Google Business Profile.",
      },
      {
        status: error instanceof GoogleBusinessError ? error.status : 502,
      }
    );
  }
}
