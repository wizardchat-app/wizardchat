use matrix_sdk::{
    ruma::{
        api::{
            client::rtc::livekit::{delegate_delayed_leave, get_token},
            error::IntoHttpError,
            path_builder::PathBuilder,
            Metadata, OutgoingRequest,
        },
        OwnedRoomId, OwnedServerName,
    },
    Client, HttpResult,
};

const STABLE_FEATURE: &str = "org.matrix.msc4195.stable";
const UNSTABLE_PATH: &str = "/_matrix/client/unstable/io.element.msc4195/rtc/";
const STABLE_PATH: &str = "/_matrix/client/v1/rtc/";

// SDK workaround (0.21): it only knows the unstable paths, which newer servers don't have to keep
#[derive(Clone, Debug)]
struct Stable<R>(R);

impl<R: Metadata> Metadata for Stable<R> {
    const METHOD: http::Method = R::METHOD;
    const RATE_LIMITED: bool = R::RATE_LIMITED;
    type Authentication = R::Authentication;
    type PathBuilder = R::PathBuilder;
    const PATH_BUILDER: Self::PathBuilder = R::PATH_BUILDER;
}

impl<R: OutgoingRequest> OutgoingRequest for Stable<R> {
    type Body = R::Body;
    type EndpointError = R::EndpointError;
    type IncomingResponse = R::IncomingResponse;

    fn try_into_http_request_inner(
        self,
        base_url: &str,
        path_builder_input: <Self::PathBuilder as PathBuilder>::Input<'_>,
    ) -> Result<http::Request<Self::Body>, IntoHttpError> {
        let mut request = self
            .0
            .try_into_http_request_inner(base_url, path_builder_input)?;
        let stable = request
            .uri()
            .to_string()
            .replacen(UNSTABLE_PATH, STABLE_PATH, 1);
        if let Ok(uri) = stable.parse() {
            *request.uri_mut() = uri;
        }
        Ok(request)
    }
}

async fn has_stable_api(client: &Client) -> bool {
    client
        .unstable_features()
        .await
        .is_ok_and(|features| features.iter().any(|f| f.as_ref() == STABLE_FEATURE))
}

pub(crate) async fn token(
    client: &Client,
    url: &str,
    server: Option<OwnedServerName>,
    room_id: OwnedRoomId,
    slot_id: &str,
    member_id: &str,
) -> HttpResult<String> {
    let mut request =
        get_token::v1::Request::new(url.into(), room_id, slot_id.into(), member_id.into());
    request.server_name = server;
    let response = if has_stable_api(client).await {
        client.send(Stable(request)).await?
    } else {
        client.send(request).await?
    };
    Ok(response.jwt)
}

/// Lets the homeserver send the delayed leave as soon as the SFU loses us.
pub(crate) async fn delegate_leave(
    client: &Client,
    url: &str,
    room_id: OwnedRoomId,
    slot_id: &str,
    member_id: &str,
    delay_id: &str,
) -> HttpResult<()> {
    let request = delegate_delayed_leave::v1::Request::new(
        url.into(),
        room_id,
        slot_id.into(),
        member_id.into(),
        delay_id.into(),
    );
    if has_stable_api(client).await {
        client.send(Stable(request)).await?;
    } else {
        client.send(request).await?;
    }
    Ok(())
}
