import {
  NextResponse,
} from "next/server";

import { GoogleBusinessError, googleBusinessHttpError, googleBusinessToken } from "@/lib/google-business-api";

export const dynamic =
  "force-dynamic";


const GOOGLE_ACCOUNTS_URL =
  "https://mybusinessaccountmanagement.googleapis.com/v1/accounts";

const GOOGLE_BUSINESS_INFORMATION_URL =
  "https://mybusinessbusinessinformation.googleapis.com/v1";

const LOCATION_READ_MASK = [
  "name",
  "title",
  "storeCode",
  "websiteUri",
  "phoneNumbers",
  "storefrontAddress",
  "categories",
  "metadata",
  "openInfo",
].join(",");

type GoogleBusinessAccount = {
  name: string;
  accountName?: string;
  type?: string;
};

type GoogleBusinessLocation = {
  name: string;
  title?: string;
  storeCode?: string;
  websiteUri?: string;
  phoneNumbers?: {
    primaryPhone?: string;
    additionalPhones?: string[];
  };
  storefrontAddress?: {
    regionCode?: string;
    languageCode?: string;
    postalCode?: string;
    administrativeArea?: string;
    locality?: string;
    addressLines?: string[];
  };
  categories?: {
    primaryCategory?: {
      name?: string;
      displayName?: string;
    };
    additionalCategories?: Array<{
      name?: string;
      displayName?: string;
    }>;
  };
  metadata?: {
    placeId?: string;
    mapsUri?: string;
    newReviewUri?: string;
  };
  openInfo?: {
    status?: string;
  };
};

export async function GET() {
  try {
    const accessToken = await googleBusinessToken();
    const accountsResponse =
      await fetch(
        GOOGLE_ACCOUNTS_URL,
        {
          headers: {
            Authorization:
              `Bearer ${accessToken}`,
          },
          cache:
            "no-store",
        }
      );

    const accountsResult =
      await accountsResponse.json();

    if (
      !accountsResponse.ok
    ) {
      throw googleBusinessHttpError(accountsResponse.status);
    }

    const accounts =
      (accountsResult.accounts ??
        []) as GoogleBusinessAccount[];

    const locations:
      Array<
        GoogleBusinessLocation & {
          account_name: string;
          account_label: string;
        }
      > = [];

    for (
      const account of accounts
    ) {
      if (
        !account.name
      ) {
        continue;
      }

      const params =
        new URLSearchParams({
          readMask:
            LOCATION_READ_MASK,
          pageSize:
            "100",
        });

      const locationsResponse =
        await fetch(
          `${GOOGLE_BUSINESS_INFORMATION_URL}/${account.name}/locations?${params.toString()}`,
          {
            headers: {
              Authorization:
                `Bearer ${accessToken}`,
            },
            cache:
              "no-store",
          }
        );

      const locationsResult =
        await locationsResponse.json();

      if (
        !locationsResponse.ok
      ) {
        throw new Error(
          locationsResult.error
            ?.message ??
            `Impossible de récupérer les établissements du compte ${account.accountName ?? account.name}.`
        );
      }

      for (
        const location of
          (locationsResult.locations ??
            []) as GoogleBusinessLocation[]
      ) {
        locations.push({
          ...location,
          account_name:
            account.name,
          account_label:
            account.accountName ??
            account.name,
        });
      }
    }

    return NextResponse.json({
      success:
        true,
      connected:
        true,
      count:
        locations.length,
      locations:
        locations.map(
          (location) => ({
            name:
              location.name,
            title:
              location.title ??
              "",
            account_name:
              location.account_name,
            account_label:
              location.account_label,
            store_code:
              location.storeCode ??
              null,
            website_uri:
              location.websiteUri ??
              null,
            primary_phone:
              location.phoneNumbers
                ?.primaryPhone ??
              null,
            address:
              location.storefrontAddress ??
              null,
            primary_category:
              location.categories
                ?.primaryCategory
                ?.displayName ??
              null,
            place_id:
              location.metadata
                ?.placeId ??
              null,
            maps_uri:
              location.metadata
                ?.mapsUri ??
              null,
            new_review_uri:
              location.metadata
                ?.newReviewUri ??
              null,
            open_status:
              location.openInfo
                ?.status ??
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
            : "Impossible de récupérer les établissements Google Business Profile.",
      },
      {
        status: error instanceof GoogleBusinessError ? error.status : 502,
      }
    );
  }
}
