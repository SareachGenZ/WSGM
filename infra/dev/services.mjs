// Service order determines local ports, starting at 4001.
export const services =
  "auth user event guest invitation gift collection reporting notification file audit".split(" ");

export function communicationsEnv(origin, internal, brokerUrl) {
  const address = (service) => origin(4001 + services.indexOf(service));
  return {
    gateway: {
      INVITATION_SERVICE_ORIGIN: address("invitation"),
      NOTIFICATION_SERVICE_ORIGIN: address("notification"),
    },
    invitation: {
      ...internal,
      BROKER_URL: brokerUrl,
      EVENT_SERVICE_ORIGIN: address("event"),
      GUEST_SERVICE_ORIGIN: address("guest"),
    },
    notification: { ...internal, BROKER_URL: brokerUrl },
  };
}
